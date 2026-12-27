import { canEnrichCustomer } from './enrichment-policy.js';
import { AppError } from '../../errors/index.js';
import type { CrmRepository, CrmTransaction } from './repository.js';
import type {
  CustomerJobHistoryQuery,
  CustomerOperationalSummary,
  JobHistoryReadPort,
  PaginatedJobHistory,
} from '../job-cards/history-port.js';
import type {
  AppendCrmAuditInput,
  Contact,
  ContactFilters,
  CrmActor,
  Customer,
  CustomerCompletenessProjection,
  CustomerFilters,
  CustomerStatus,
  CustomerType,
  EnrichCustomerInput,
  MissingInfoCode,
} from './types.js';
import { CONTACT_CREATE_FIELDS, CUSTOMER_ENRICHMENT_FIELDS, normalizeTaxNumber, normalizeTurkishPhone } from './types.js';

export type CreateCustomerInput = {
  name: string; customerType: CustomerType; status?: CustomerStatus;
  taxNumber: string | null; phone: string | null; email: string | null;
  city: string | null; district: string | null; address: string | null;
  assignedStaffUserId: string | null;
};
export type UpdateCustomerInput = Omit<CreateCustomerInput, 'status'> & { expectedVersion: number };
export type CreateContactInput = {
  name: string; title: string | null; phone: string | null; email: string | null;
};
export type CreateContactManagementInput = CreateContactInput & { rejectDuplicatePhone?: true };
export type UpdateContactInput = CreateContactInput & { expectedVersion: number };
export type PrimaryContactResult = { contact: Contact; previousPrimaryContactId: string | null };
export type CustomerJobHistoryInput = Pick<
  CustomerJobHistoryQuery,
  'status' | 'type' | 'limit' | 'offset' | 'includeSaleCapability'
>;

const forbidden = () => new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz yok.');
const customerNotFound = () => new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
const contactNotFound = () => new AppError('CONTACT_NOT_FOUND', 404, 'İlgili kişi bulunamadı.');
const phoneValidation = () => new AppError(
  'VALIDATION_ERROR', 400, 'Geçerli bir telefon numarası girin.',
  { fieldErrors: { phone: 'Geçerli bir telefon numarası girin.' } },
);

/**
 * Slice 3 completeness predicate: a phone is usable only when the existing
 * normalization contract resolves it to canonical form. Blank and arbitrary
 * historical text count as missing for the advisory projection; stored values
 * are never modified by this read.
 */
function hasUsablePhone(value: string | null) {
  return normalizeTurkishPhone(value) !== null;
}
const versionConflict = (currentVersion?: number) => new AppError(
  'VERSION_CONFLICT', 409, 'Kayıt başka bir kullanıcı tarafından güncellendi.',
  currentVersion === undefined ? null : { currentVersion },
);

function requireWriter(actor: CrmActor) {
  if (actor.role !== 'ADMIN' && actor.role !== 'MANAGER') throw forbidden();
}

function requireAdmin(actor: CrmActor) {
  if (actor.role !== 'ADMIN') throw forbidden();
}

function requireCustomerCreator(actor: CrmActor) {
  if (actor.role !== 'ADMIN' && actor.role !== 'MANAGER' && actor.role !== 'STAFF') throw forbidden();
}

function required(value: string, label: string) {
  const cleaned = value.trim();
  if (!cleaned) throw new AppError('VALIDATION_ERROR', 400, `${label} alanı zorunludur.`);
  return cleaned;
}

function optional(value: string | null) {
  return value?.trim() || null;
}

/**
 * Interactive customer create contract: phone is optional, but a supplied
 * non-empty value must still be a valid Turkish phone. normalizeTurkishPhone
 * returns null for both blank and malformed input, so emptiness is checked
 * first to distinguish "not provided" (stored as null) from "malformed"
 * (rejected with the existing phone validation error).
 * Operational import/demo/seed writers have separate contracts; the database
 * remains nullable for those paths and historical rows.
 */
function optionalCreatePhone(value: string | null) {
  if (value === null || value.trim() === '') return null;
  const phone = normalizeTurkishPhone(value);
  if (phone === null) throw phoneValidation();
  return phone;
}

/**
 * Customer edit contract: a resolvable number is stored in canonical form,
 * anything else is preserved verbatim (trimmed). Editing a historical customer
 * that has no phone, or a free-text phone, must keep working.
 */
function editablePhone(value: string | null) {
  return normalizeTurkishPhone(value) ?? optional(value);
}

/**
 * Management contact create with the opt-in duplicate-phone guard: the phone
 * must resolve through normalizeTurkishPhone and is stored in canonical form.
 * Without the flag, management creation keeps its existing optional free-form
 * contract (optional(input.phone)) and never runs this validation.
 */
function requiredContactPhone(value: string | null) {
  const phone = normalizeTurkishPhone(value);
  if (phone === null) throw phoneValidation();
  return phone;
}

function audit(
  actor: CrmActor,
  subjectType: AppendCrmAuditInput['subjectType'],
  subjectId: string,
  eventType: AppendCrmAuditInput['eventType'],
  oldValue: Record<string, unknown> | null,
  newValue: Record<string, unknown> | null,
  metadata: Record<string, unknown> = {},
): AppendCrmAuditInput {
  return { organizationId: actor.organizationId, actorUserId: actor.id, subjectType,
    subjectId, eventType, oldValue, newValue, metadata };
}

function isTaxConflict(error: unknown) {
  const value = error as { code?: string; constraint?: string };
  return value.code === '23505' && value.constraint === 'customers_organization_tax_number_unique';
}

export class CrmService {
  constructor(
    private readonly repository: CrmRepository,
    private readonly jobHistoryReadPort?: JobHistoryReadPort,
  ) {}

  listCustomers(actor: CrmActor, filters: CustomerFilters) {
    return this.repository.listCustomers(actor.organizationId, filters);
  }

  async getCustomer(actor: CrmActor, customerId: string) {
    const detail = await this.repository.getCustomerDetail(actor, customerId);
    if (!detail) throw customerNotFound();
    if (!this.jobHistoryReadPort) return detail;
    const [open, completed] = await Promise.all([
      this.jobHistoryReadPort.listCustomerJobHistory({
        organizationId: actor.organizationId,
        customerId,
        actor,
        status: 'open',
        limit: 1,
        offset: 0,
      }),
      this.jobHistoryReadPort.listCustomerJobHistory({
        organizationId: actor.organizationId,
        customerId,
        actor,
        status: 'completed',
        limit: 1,
        offset: 0,
      }),
    ]);
    return { ...detail, openJobCount: open.total, completedJobCount: completed.total };
  }

  async listCustomerJobHistory(
    actor: CrmActor,
    customerId: string,
    input: CustomerJobHistoryInput,
  ): Promise<PaginatedJobHistory> {
    if (!this.jobHistoryReadPort) {
      throw new AppError('HISTORY_UNAVAILABLE', 404, 'İş geçmişi kullanılamıyor.');
    }
    if (!await this.repository.getCustomerDetail(actor, customerId)) throw customerNotFound();
    return this.jobHistoryReadPort.listCustomerJobHistory({
      organizationId: actor.organizationId,
      customerId,
      actor,
      ...input,
    });
  }

  async getCustomerOperationalSummary(
    actor: CrmActor,
    customerId: string,
    now: Date = new Date(),
    includeSaleCapability = true,
  ): Promise<CustomerOperationalSummary> {
    const readPort = this.jobHistoryReadPort;
    if (!readPort?.getCustomerOperationalSummary) {
      throw new AppError('HISTORY_UNAVAILABLE', 404, 'İş geçmişi kullanılamıyor.');
    }
    if (!await this.repository.getCustomerDetail(actor, customerId)) throw customerNotFound();
    return readPort.getCustomerOperationalSummary({
      organizationId: actor.organizationId,
      customerId,
      actor,
      now, includeSaleCapability,
    });
  }

  async createCustomer(actor: CrmActor, input: CreateCustomerInput) {
    requireCustomerCreator(actor);
    const phone = optionalCreatePhone(input.phone);
    const staffCreated = actor.role === 'STAFF';
    const status = staffCreated ? 'prospect' : input.status ?? 'prospect';
    if (status !== 'prospect' && status !== 'active') {
      throw new AppError('VALIDATION_ERROR', 400, 'Başlangıç müşteri durumu prospect veya active olmalıdır.');
    }
    try {
      return await this.repository.execute(async (tx) => {
        const assignedStaffUserId = staffCreated ? actor.id : input.assignedStaffUserId;
        if (assignedStaffUserId) await this.requireEligibleStaff(tx, actor, assignedStaffUserId);
        const created = await tx.createCustomer({
          organizationId: actor.organizationId, name: required(input.name, 'name'),
          customerType: input.customerType, taxNumber: normalizeTaxNumber(input.taxNumber),
          phone, email: optional(input.email)?.toLowerCase() ?? null,
          city: optional(input.city), district: optional(input.district), address: optional(input.address),
          assignedStaffUserId, status,
        });
        await tx.appendAudit(audit(actor, 'CUSTOMER', created.id, 'CUSTOMER_CREATED', null,
          { customerType: created.customerType, status: created.status,
            assignedStaffUserId: created.assignedStaffUserId }));
        return created;
      });
    } catch (error) {
      if (isTaxConflict(error)) {
        throw new AppError('CUSTOMER_TAX_NUMBER_EXISTS', 409, 'Bu vergi numarası başka bir müşteride kullanılıyor.');
      }
      throw error;
    }
  }

  async createEnrichmentContact(actor: CrmActor, customerId: string, input: CreateContactInput & { expectedVersion: number }) {
    if (actor.role !== 'STAFF') throw forbidden();
    if (Object.keys(input).some((key) => key !== 'expectedVersion' && !CONTACT_CREATE_FIELDS.some((field) => field === key))
      || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new AppError('VALIDATION_ERROR', 400, 'İlgili kişi alanlarını ve expectedVersion gönderin.');
    }
    return this.repository.execute(async (tx) => {
      const { customer: current, job, allowed } = await this.enrichmentScope(tx, actor, customerId);
      if (!allowed) throw forbidden();
      if (current.version !== input.expectedVersion) throw versionConflict(current.version);
      const customer = await tx.enrichCustomer({ organizationId: actor.organizationId, customerId, expectedVersion: input.expectedVersion,
        phone: current.phone, email: current.email, city: current.city, district: current.district, address: current.address });
      if (!customer) throw versionConflict();
      // This action never sets/changes the aggregate's primary contact. Consuming
      // the customer version prevents duplicate creation on a stale/lost retry.
      const contact = await tx.createContact({ organizationId: actor.organizationId, customerId,
        name: required(input.name, 'name'), title: optional(input.title), phone: optional(input.phone),
        email: optional(input.email)?.toLowerCase() ?? null, isActive: true, isPrimary: false });
      await tx.appendAudit(audit(actor, 'CONTACT', contact.id, 'CONTACT_CREATED', null,
        { customerId, isActive: true, isPrimary: false }, { action: 'STAFF_ENRICHMENT', customerId,
          changedFields: [...CONTACT_CREATE_FIELDS], jobCardId: job?.id ?? null,
          authorization: job ? 'active-job-assignment' : 'customer-assignment' }));
      return { customer, contact };
    });
  }

  async getEnrichmentScope(actor: CrmActor, customerId: string) {
    return this.repository.execute(async (tx) => {
      const { allowed } = await this.enrichmentScope(tx, actor, customerId);
      return { canEnrich: allowed, canCreateContact: allowed };
    });
  }

  /**
   * Canonical customer-completeness projection (Slice 3). One function owns
   * the missing-field rules so no frontend component re-derives them:
   * - CUSTOMER_PHONE_MISSING: no usable customer phone.
   * - ACTIVE_CONTACT_MISSING: no active contact at all (exclusive with the
   *   contact-phone code).
   * - CONTACT_PHONE_MISSING: active contacts exist but none has a usable
   *   phone. Reachability-based; primary-contact absence alone is not a code.
   * Advisory only: never a submit gate, never a quality score.
   */
  async getCustomerCompleteness(
    actor: CrmActor,
    customerId: string,
  ): Promise<CustomerCompletenessProjection> {
    const facts = await this.repository.getCompletenessFacts(actor.organizationId, customerId);
    if (!facts) throw customerNotFound();
    const missingInfo: MissingInfoCode[] = [];
    if (!hasUsablePhone(facts.phone)) missingInfo.push('CUSTOMER_PHONE_MISSING');
    if (facts.activeContactPhones.length === 0) {
      missingInfo.push('ACTIVE_CONTACT_MISSING');
    } else if (!facts.activeContactPhones.some((phone) => hasUsablePhone(phone))) {
      missingInfo.push('CONTACT_PHONE_MISSING');
    }
    return { missingInfo };
  }

  private async enrichmentScope(tx: CrmTransaction, actor: CrmActor, customerId: string) {
    const customer = await this.requireCustomer(tx, actor, customerId);
    let job = null;
    if (actor.role === 'STAFF' && customer.status !== 'inactive' && customer.assignedStaffUserId !== actor.id) {
      try { job = await tx.lockEnrichmentJob(actor, customerId); } catch (error) {
        if ((error as { code?: string }).code === '55P03') throw versionConflict();
        throw error;
      }
    }
    return { customer, job, allowed: canEnrichCustomer(actor, customer, job) };
  }

  async enrichCustomer(actor: CrmActor, customerId: string, input: EnrichCustomerInput) {
    if (actor.role !== 'STAFF') throw forbidden();
    if (Object.keys(input).some((key) => key !== 'expectedVersion' && !CUSTOMER_ENRICHMENT_FIELDS.some((field) => field === key))
      || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1
      || !CUSTOMER_ENRICHMENT_FIELDS.some((field) => Object.hasOwn(input, field))) {
      throw new AppError('VALIDATION_ERROR', 400, 'Yalnız iletişim alanlarını ve expectedVersion gönderin.');
    }
    return this.repository.execute(async (tx) => {
      const { customer: current, job, allowed } = await this.enrichmentScope(tx, actor, customerId);
      if (!allowed) throw forbidden();
      if (current.version !== input.expectedVersion) throw versionConflict(current.version);
      const fields = { phone: current.phone, email: current.email, city: current.city, district: current.district, address: current.address };
      for (const field of CUSTOMER_ENRICHMENT_FIELDS) {
        if (!Object.hasOwn(input, field)) continue;
        const value = input[field];
        if (value !== null && typeof value !== 'string') throw new AppError('VALIDATION_ERROR', 400, 'İletişim alanı metin veya null olmalıdır.');
        fields[field] = field === 'phone' ? editablePhone(value ?? null) : field === 'email' ? optional(value ?? null)?.toLowerCase() ?? null : optional(value ?? null);
      }
      const changedFields = CUSTOMER_ENRICHMENT_FIELDS.filter((field) => current[field] !== fields[field]);
      if (!changedFields.length) return current;
      const updated = await tx.enrichCustomer({ ...fields, organizationId: actor.organizationId, customerId, expectedVersion: input.expectedVersion });
      if (!updated) throw versionConflict();
      await tx.appendAudit(audit(actor, 'CUSTOMER', customerId, 'CUSTOMER_FIELDS_UPDATED', null, null,
        { action: 'STAFF_ENRICHMENT', changedFields, jobCardId: job?.id ?? null, authorization: job ? 'active-job-assignment' : 'customer-assignment' }));
      return updated;
    });
  }

  async updateCustomer(actor: CrmActor, customerId: string, input: UpdateCustomerInput) {
    requireWriter(actor);
    try {
      return await this.repository.execute(async (tx) => {
        if (input.assignedStaffUserId) await this.requireEligibleStaff(tx, actor, input.assignedStaffUserId);
        const current = await this.requireCustomer(tx, actor, customerId);
        if (current.version !== input.expectedVersion) throw versionConflict(current.version);
        const updated = await tx.updateCustomer({
          organizationId: actor.organizationId, customerId, expectedVersion: input.expectedVersion,
          name: required(input.name, 'name'), customerType: input.customerType,
          taxNumber: normalizeTaxNumber(input.taxNumber), phone: editablePhone(input.phone),
          email: optional(input.email)?.toLowerCase() ?? null, city: optional(input.city),
          district: optional(input.district), address: optional(input.address),
          assignedStaffUserId: input.assignedStaffUserId,
        });
        if (!updated) throw versionConflict();
        const changedFields = (['name', 'customerType', 'taxNumber', 'phone', 'email', 'city',
          'district', 'address'] as const).filter((field) => current[field] !== updated[field]);
        if (changedFields.length) await tx.appendAudit(audit(actor, 'CUSTOMER', current.id,
          'CUSTOMER_FIELDS_UPDATED', null, null, { changedFields }));
        if (current.assignedStaffUserId !== updated.assignedStaffUserId) {
          await tx.appendAudit(audit(actor, 'CUSTOMER', current.id, 'CUSTOMER_ASSIGNEE_CHANGED',
            { assignedStaffUserId: current.assignedStaffUserId },
            { assignedStaffUserId: updated.assignedStaffUserId }));
        }
        return updated;
      });
    } catch (error) {
      if (isTaxConflict(error)) throw new AppError('CUSTOMER_TAX_NUMBER_EXISTS', 409, 'Bu vergi numarası başka bir müşteride kullanılıyor.');
      throw error;
    }
  }

  activateCustomer(actor: CrmActor, customerId: string, expectedVersion: number) {
    requireWriter(actor);
    return this.changeCustomerStatus(actor, customerId, expectedVersion, 'active');
  }

  deactivateCustomer(actor: CrmActor, customerId: string, expectedVersion: number) {
    requireWriter(actor);
    return this.changeCustomerStatus(actor, customerId, expectedVersion, 'inactive');
  }

  async deleteCustomer(actor: CrmActor, customerId: string, expectedVersion: number) {
    requireAdmin(actor);
    try {
      await this.repository.execute(async (tx) => {
        const current = await this.requireCustomer(tx, actor, customerId);
        if (current.version !== expectedVersion) throw versionConflict(current.version);
        if (await tx.customerHasAnyJobs(actor.organizationId, customerId)) {
          throw new AppError(
            'CUSTOMER_HAS_OPERATION_HISTORY',
            409,
            'Bu müşteri geçmiş iş veya teslimat kayıtlarında kullanıldığı için silinemez.',
          );
        }
        await tx.deleteContactsForCustomer(actor.organizationId, customerId);
        const deleted = await tx.deleteCustomer(actor.organizationId, customerId);
        if (!deleted) throw customerNotFound();
        await tx.appendAudit(audit(
          actor,
          'CUSTOMER',
          customerId,
          'CUSTOMER_DELETED',
          { name: current.name, status: current.status, customerType: current.customerType },
          null,
        ));
      });
    } catch (error) {
      const value = error as { code?: string };
      if (value.code === '23503') {
        throw new AppError(
          'CUSTOMER_HAS_OPERATION_HISTORY',
          409,
          'Bu müşteri geçmiş iş veya teslimat kayıtlarında kullanıldığı için silinemez.',
        );
      }
      throw error;
    }
  }

  private async changeCustomerStatus(actor: CrmActor, customerId: string, expectedVersion: number, next: 'active' | 'inactive') {
    return this.repository.execute(async (tx) => {
      const current = await this.requireCustomer(tx, actor, customerId);
      if (current.version !== expectedVersion) throw versionConflict(current.version);
      const valid = next === 'active' ? current.status === 'inactive' : current.status === 'active' || current.status === 'prospect';
      if (!valid) throw new AppError('INVALID_CUSTOMER_STATUS_TRANSITION', 409, 'Müşteri durumu bu işlem için uygun değil.');
      if (next === 'inactive' && await tx.customerHasActiveJobs(actor.organizationId, customerId)) {
        throw new AppError('CUSTOMER_HAS_ACTIVE_JOB_CARDS', 409, 'Müşterinin açık işleri bulunuyor.');
      }
      const updated = await tx.setCustomerStatus({ organizationId: actor.organizationId,
        customerId, expectedVersion, status: next });
      if (!updated) throw versionConflict();
      await tx.appendAudit(audit(actor, 'CUSTOMER', customerId,
        next === 'active' ? 'CUSTOMER_ACTIVATED' : 'CUSTOMER_DEACTIVATED',
        { status: current.status }, { status: updated.status }));
      return updated;
    });
  }

  async listContacts(actor: CrmActor, customerId: string, filters: ContactFilters) {
    if (!await this.repository.getCustomerDetail(actor, customerId)) throw customerNotFound();
    return this.repository.listContacts(actor.organizationId, customerId, filters);
  }

  async getContact(actor: CrmActor, customerId: string, contactId: string) {
    return (await this.repository.getContact(actor.organizationId, customerId, contactId)) ?? Promise.reject(contactNotFound());
  }

  async createContact(actor: CrmActor, customerId: string, input: CreateContactManagementInput) {
    requireWriter(actor);
    if (Object.hasOwn(input, 'rejectDuplicatePhone') && input.rejectDuplicatePhone !== true) {
      throw new AppError('VALIDATION_ERROR', 400, 'rejectDuplicatePhone yalnızca true olabilir.');
    }
    const guardedPhone = input.rejectDuplicatePhone === true ? requiredContactPhone(input.phone) : null;
    const phone = guardedPhone ?? optional(input.phone);
    return this.repository.execute(async (tx) => {
      const parent = await this.requireCustomer(tx, actor, customerId);
      if (parent.status === 'inactive') throw new AppError('CUSTOMER_INACTIVE', 409, 'Pasif müşteriye ilgili kişi eklenemez.');
      const active = await tx.lockActiveContacts(actor.organizationId, customerId);
      if (guardedPhone !== null && active.some((contact) =>
        normalizeTurkishPhone(contact.phone) === guardedPhone)) {
        throw new AppError('CONTACT_PHONE_EXISTS', 409,
          'Bu telefon numarası bu müşterinin aktif bir ilgili kişisinde zaten kayıtlı.');
      }
      const created = await tx.createContact({ organizationId: actor.organizationId, customerId,
        name: required(input.name, 'name'), title: optional(input.title), phone,
        email: optional(input.email)?.toLowerCase() ?? null, isActive: true, isPrimary: active.length === 0 });
      await tx.appendAudit(audit(actor, 'CONTACT', created.id, 'CONTACT_CREATED', null,
        { customerId, isPrimary: created.isPrimary, isActive: created.isActive }));
      return created;
    });
  }

  async updateContact(actor: CrmActor, customerId: string, contactId: string, input: UpdateContactInput) {
    requireWriter(actor);
    return this.repository.execute(async (tx) => {
      await this.requireCustomer(tx, actor, customerId);
      const current = await this.requireContact(tx, actor, customerId, contactId);
      if (current.version !== input.expectedVersion) throw versionConflict(current.version);
      const updated = await tx.updateContact({ organizationId: actor.organizationId, customerId,
        contactId, expectedVersion: input.expectedVersion, name: required(input.name, 'name'),
        title: optional(input.title), phone: optional(input.phone),
        email: optional(input.email)?.toLowerCase() ?? null });
      if (!updated) throw versionConflict();
      const changedFields = (['name', 'title', 'phone', 'email'] as const)
        .filter((field) => current[field] !== updated[field]);
      if (changedFields.length) await tx.appendAudit(audit(actor, 'CONTACT', contactId,
        'CONTACT_FIELDS_UPDATED', null, null, { changedFields }));
      return updated;
    });
  }

  activateContact(actor: CrmActor, customerId: string, contactId: string, expectedVersion: number) {
    requireWriter(actor);
    return this.changeContactActive(actor, customerId, contactId, expectedVersion, true);
  }

  deactivateContact(actor: CrmActor, customerId: string, contactId: string, expectedVersion: number) {
    requireWriter(actor);
    return this.changeContactActive(actor, customerId, contactId, expectedVersion, false);
  }

  async deleteContact(actor: CrmActor, customerId: string, contactId: string, expectedVersion: number) {
    requireAdmin(actor);
    try {
      await this.repository.execute(async (tx) => {
        const current = await this.requireContact(tx, actor, customerId, contactId);
        if (current.version !== expectedVersion) throw versionConflict(current.version);
        if (await tx.contactHasAnyJobs(actor.organizationId, contactId)) {
          throw new AppError(
            'CONTACT_HAS_OPERATION_HISTORY',
            409,
            'Bu kişi operasyon geçmişinde kullanıldığı için kalıcı olarak silinemez.',
          );
        }
        const deleted = await tx.deleteContact(actor.organizationId, customerId, contactId);
        if (!deleted) throw contactNotFound();
        await tx.appendAudit(audit(
          actor,
          'CONTACT',
          contactId,
          'CONTACT_DELETED',
          { customerId, name: current.name, isPrimary: current.isPrimary, isActive: current.isActive },
          null,
        ));
      });
    } catch (error) {
      const value = error as { code?: string };
      if (value.code === '23503') {
        throw new AppError(
          'CONTACT_HAS_OPERATION_HISTORY',
          409,
          'Bu kişi operasyon geçmişinde kullanıldığı için kalıcı olarak silinemez.',
        );
      }
      throw error;
    }
  }

  private async changeContactActive(actor: CrmActor, customerId: string, contactId: string, expectedVersion: number, active: boolean) {
    return this.repository.execute(async (tx) => {
      const parent = await this.requireCustomer(tx, actor, customerId);
      if (active && parent.status === 'inactive') throw new AppError('CUSTOMER_INACTIVE', 409, 'Pasif müşterinin ilgili kişisi aktifleştirilemez.');
      const current = await this.requireContact(tx, actor, customerId, contactId);
      if (current.version !== expectedVersion) throw versionConflict(current.version);
      if (current.isActive === active) throw new AppError('INVALID_CONTACT_STATUS_TRANSITION', 409, 'İlgili kişi durumu bu işlem için uygun değil.');
      if (!active && await tx.contactHasActiveJobs(actor.organizationId, contactId)) {
        throw new AppError('CONTACT_HAS_ACTIVE_JOB_CARDS', 409, 'İlgili kişinin açık işleri bulunuyor.');
      }
      const updated = await tx.setContactActive({ organizationId: actor.organizationId,
        customerId, contactId, expectedVersion, isActive: active });
      if (!updated) throw versionConflict();
      await tx.appendAudit(audit(actor, 'CONTACT', contactId,
        active ? 'CONTACT_ACTIVATED' : 'CONTACT_DEACTIVATED',
        { isActive: current.isActive }, { isActive: updated.isActive }));
      return updated;
    });
  }

  async makePrimary(actor: CrmActor, customerId: string, contactId: string, expectedVersion: number): Promise<PrimaryContactResult> {
    requireWriter(actor);
    return this.repository.execute(async (tx) => {
      await this.requireCustomer(tx, actor, customerId);
      const contacts = await tx.lockContactsForPrimary(actor.organizationId, customerId, contactId);
      const target = contacts.find((item) => item.id === contactId);
      if (!target) throw contactNotFound();
      if (!target.isActive) {
        throw new AppError('CONTACT_PRIMARY_REQUIRES_ACTIVE', 409, 'Yalnız aktif ilgili kişi birincil yapılabilir.');
      }
      if (target.version !== expectedVersion) throw versionConflict(target.version);
      if (target.isPrimary) throw new AppError('CONTACT_ALREADY_PRIMARY', 409, 'İlgili kişi zaten birincil.');
      const previous = contacts.find((item) => item.isPrimary && item.isActive) ?? null;
      if (previous) await tx.clearPrimary(previous.id);
      const updated = await tx.setPrimary(target.id, expectedVersion);
      if (!updated) throw versionConflict();
      await tx.appendAudit(audit(actor, 'CONTACT', updated.id, 'CONTACT_MADE_PRIMARY',
        { contactId: previous?.id ?? null }, { contactId: updated.id }));
      return { contact: updated, previousPrimaryContactId: previous?.id ?? null };
    });
  }

  private async requireEligibleStaff(tx: CrmTransaction, actor: CrmActor, userId: string) {
    const user = await tx.lockUser(actor.organizationId, userId);
    if (!user || user.role !== 'STAFF' || !user.isActive) {
      throw new AppError('CUSTOMER_ASSIGNEE_NOT_ELIGIBLE', 409, 'Sorumlu personel aktif bir personel olmalıdır.');
    }
    return user;
  }

  private async requireCustomer(tx: CrmTransaction, actor: CrmActor, customerId: string) {
    return (await tx.lockCustomer(actor.organizationId, customerId)) ?? Promise.reject(customerNotFound());
  }

  private async requireContact(tx: CrmTransaction, actor: CrmActor, customerId: string, contactId: string) {
    return (await tx.lockContact(actor.organizationId, customerId, contactId)) ?? Promise.reject(contactNotFound());
  }
}
