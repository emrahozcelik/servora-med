import type { CurrentUser } from '../services/api';
import { jobStatusLabels } from './job-labels';
import type {
  AssignmentOffer,
  DeliveryItem,
  FollowUpCycleEndReason,
  JobCard,
  JobCardInvalidationReasonCode,
  JobCardStatus,
  JobLifecycleFacts,
  JobWorkflowContext,
  LifecycleCommand,
  MeetingDetails,
  SubmissionRequirement,
} from './jobs-api';

export type WorkflowPhase = 'CREATED' | 'ACCEPTANCE' | 'EXECUTION' | 'REVIEW' | 'COMPLETION';
export type WorkflowPhaseState = 'complete' | 'current' | 'upcoming' | 'skipped' | 'attention';
export type ExpectedRole = 'STAFF' | 'MANAGEMENT' | null;

export type TransitionPresentation = {
  command: LifecycleCommand;
  label: string;
  consequence: string;
  successMessage: string;
  confirmation?: { title: string; details: string[]; confirmLabel: string };
};

export type RecordEditPresentation = {
  action: 'EDIT_JOB_FIELDS' | 'WITHDRAW_AND_EDIT_JOB_FIELDS';
  label: string;
  consequence: string;
  confirmation?: { title: string; details: string[]; confirmLabel: string };
};

export type ScheduleEditPresentation = {
  label: string;
  optional: boolean;
};

export type JobWorkflowPresentation = {
  currentPhase: WorkflowPhase | null;
  phaseItems: Array<{ phase: WorkflowPhase; label: string; state: WorkflowPhaseState }>;
  revisionLoop: {
    active: true;
    returnedFrom: 'REVIEW';
    returnedTo: 'EXECUTION';
    reason: string | null;
    actorName: string | null;
    at: string | null;
  } | null;
  responsibility: {
    role: ExpectedRole;
    title: string;
    description: string;
    consequence: string | null;
    /** Staff waiting-state facts from backend lifecycle; null when not applicable. */
    submission: { actorName: string | null; at: string | null } | null;
  };
  requirements: Array<SubmissionRequirement & { label: string }>;
  recordEditAction: RecordEditPresentation | null;
  /** Present only when backend allows EDIT_JOB_FIELDS — never derived from role/status alone. */
  scheduleEdit: ScheduleEditPresentation | null;
  primaryTransition: TransitionPresentation | null;
  secondaryTransitions: TransitionPresentation[];
  terminalState: 'COMPLETED' | 'CANCELLED' | 'INVALIDATED' | null;
  terminalDetails:
    | { kind: 'COMPLETED'; actorName: string | null; at: string | null }
    | {
      kind: 'CANCELLED'; actorName: string | null; at: string | null; reason: string | null;
      sourceStatus: JobCardStatus | null; sourceLabel: string | null;
      cycleEndReasonLabel?: string | null;
    }
    | {
      kind: 'INVALIDATED'; actorName: string | null; at: string | null;
      reasonCode: JobCardInvalidationReasonCode | null;
      sourceStatus: JobCardStatus | null; sourceLabel: string | null;
    }
    | null;
};

export type CompactWorkflowSummary = {
  ordinal: 1 | 2 | 3 | 4 | 5 | null;
  total: 5;
  label: string;
  attention: boolean;
  expectedRole: ExpectedRole;
};

export type DeriveJobWorkflowPresentationInput = {
  job: JobCard;
  user: CurrentUser;
  workflowContext: JobWorkflowContext;
  deliveryItems: DeliveryItem[];
  meetingDetails: MeetingDetails | null;
  /**
   * SALE-002 S2: the sale command a live visit pair withholds from this card
   * (`pairManagedSaleCommand`). The next-step copy then names the visit card.
   */
  pairManagedCommand?: LifecycleCommand | null;
};

export const requirementLabels: Record<SubmissionRequirement['code'], string> = {
  SALE_ORIGIN_VALID: 'Geçerli kaynak ziyaret',
  SALE_TIME_VALID: 'Gerçekleşen satış zamanı',
  SALE_ITEM_PRESENT: 'En az bir satış ürünü',
  SALE_ITEMS_VALID: 'Geçerli ürün ve miktar kayıtları',
  CUSTOMER_ELIGIBLE: 'Aktif ve geçerli müşteri',
  ASSIGNEE_ELIGIBLE: 'Aktif ve uygun sorumlu personel',
  DELIVERY_ITEM_PRESENT: 'En az bir ürün kalemi',
  DELIVERY_ITEMS_VALID: 'Ürün, amaç, miktar ve teslim zamanı',
  TASK_TITLE_VALID: 'Geçerli iş başlığı',
  MEETING_TIME_VALID: 'Gerçekleşen görüşme zamanı',
  MEETING_OUTCOME_VALID: 'Görüşme sonucu',
  MEETING_SUMMARY_PRESENT: 'Görüşme özeti',
  UNSUCCESSFUL_REASON_PRESENT: 'Başarısız görüşme nedeni',
  TYPED_SUBMISSION_DISABLED: 'Görüşme sonucu ve takip kararı',
  FOLLOW_UP_TIME_VALID: 'Takip zamanı (varsa görüşmeden sonra)',
  WEEKLY_REPORT_FOUND: 'Haftalık rapor kaydı',
  WEEKLY_DRAFT_VALID: 'Rapor bölümleri tamam',
  WEEKLY_ANSWERS_COMPLETE: 'Yönetici soruları yanıtlandı',
  WEEKLY_SOURCE_WORK_READY: 'Otomatik çalışma listesi hazır',
};

const PHASE_ORDER: WorkflowPhase[] = [
  'CREATED', 'ACCEPTANCE', 'EXECUTION', 'REVIEW', 'COMPLETION',
];

const PHASE_LABELS: Record<WorkflowPhase, string> = {
  CREATED: 'Atandı',
  ACCEPTANCE: 'Kabul edildi',
  EXECUTION: 'Uygulanıyor',
  REVIEW: 'Yönetici kontrolü',
  COMPLETION: 'Tamamlandı',
};

const MISSING_ACCEPTANCE_LABEL = 'Kabul bilgisi kaydedilmemiş';

const APPROVE_CONFIRMATION = {
  title: 'İşi tamamlamak üzeresiniz',
  details: [
    'Yönetici kontrolünü tamamlar',
    'İşi “Tamamlandı” durumuna geçirir',
    'Takip işi planını onaylar ve bağlantılı takip işini oluşturur',
    'Aktif iş listesinden kaldırır',
    'İş geçmişine onay kaydı ekler',
  ],
  confirmLabel: 'İşi onayla ve takip işini planla',
} as const;

const APPROVE_WITHOUT_FOLLOW_UP_CONFIRMATION = {
  title: 'İşi tamamlamak üzeresiniz',
  details: [
    'Yönetici kontrolünü tamamlar',
    'İşi “Tamamlandı” durumuna geçirir',
    'Aktif iş listesinden kaldırır',
    'İş geçmişine onay kaydı ekler',
  ],
  confirmLabel: 'İşi onayla',
} as const;

/**
 * SALE-002 §8.2: approve-dialog copy while the "Teslim işi aç" switch is on.
 * The dialog appends `detail` and replaces the confirm label with the one that
 * names the delivery (and the follow-up, when one is also created).
 */
export function saleDeliveryApproveCopy(hasFollowUp: boolean): { detail: string; confirmLabel: string } {
  return {
    detail: 'Satıştan planlı bir ürün teslim işi oluşturur',
    confirmLabel: hasFollowUp
      ? 'İşi onayla, takip ve teslim işlerini aç'
      : 'İşi onayla ve teslim işini aç',
  };
}

type CommandCopy = {
  label: string;
  consequence: string;
  successMessage: string;
  confirmation?: TransitionPresentation['confirmation'];
};

function isManagement(user: CurrentUser): boolean {
  return user.role === 'MANAGER' || user.role === 'ADMIN';
}

export function requiresMandatoryFollowUpProposal(
  job: Pick<JobCard, 'type' | 'engagementKind'>,
  meetingDetails?: Pick<MeetingDetails, 'outcome' | 'unsuccessfulReason'> | null,
): boolean {
  // Mirrors server JOB-008: Customer Visits and their follow-ups continue the
  // cycle on POSITIVE, or on FOLLOW_UP_REQUIRED with an unsuccessful reason.
  if (job.type !== 'SALES_MEETING'
    || (job.engagementKind !== 'CUSTOMER_VISIT' && job.engagementKind !== 'FOLLOW_UP')) {
    return false;
  }
  if (meetingDetails?.outcome === 'POSITIVE') return true;
  return meetingDetails?.outcome === 'FOLLOW_UP_REQUIRED'
    && meetingDetails.unsuccessfulReason !== null
    && meetingDetails.unsuccessfulReason !== undefined;
}

/** Mirrors server JOB-009: only SALES_MEETING / FOLLOW_UP JobCards. */
export function isFollowUpVisit(job: Pick<JobCard, 'type' | 'engagementKind'>): boolean {
  return job.type === 'SALES_MEETING' && job.engagementKind === 'FOLLOW_UP';
}

export const followUpCycleEndReasonLabels: Record<FollowUpCycleEndReason, string> = {
  NOT_INTERESTED: 'Müşteri ilgilenmiyor',
  WORKS_WITH_COMPETITOR: 'Başka firmayla çalışıyor',
  CUSTOMER_INACTIVE: 'Müşteri kapandı veya pasif',
  DUPLICATE_RECORD: 'Mükerrer kayıt',
  OTHER: 'Diğer',
};

export function isRevisionActive(lifecycle: JobLifecycleFacts): boolean {
  return lifecycle.revisionRequestedAt !== null
    && (lifecycle.submittedAt === null || lifecycle.revisionRequestedAt > lifecycle.submittedAt);
}

export function expectedRoleForStatus(status: JobCardStatus): ExpectedRole {
  switch (status) {
    case 'NEW':
    case 'ACCEPTED':
    case 'IN_PROGRESS':
    case 'REVISION_REQUESTED':
      return 'STAFF';
    case 'WAITING_APPROVAL':
      return 'MANAGEMENT';
    case 'COMPLETED':
    case 'CANCELLED':
    case 'INVALIDATED':
      return null;
  }
}

function statusToPhase(status: JobCardStatus): WorkflowPhase | null {
  switch (status) {
    case 'NEW':
      return 'CREATED';
    case 'ACCEPTED':
      return 'ACCEPTANCE';
    case 'IN_PROGRESS':
    case 'REVISION_REQUESTED':
      return 'EXECUTION';
    case 'WAITING_APPROVAL':
      return 'REVIEW';
    case 'COMPLETED':
      return 'COMPLETION';
    case 'CANCELLED':
    case 'INVALIDATED':
      return null;
  }
}

function acceptanceMissing(lifecycle: JobLifecycleFacts): boolean {
  return lifecycle.acceptedAt === null && lifecycle.startedAt !== null;
}

function phaseIndex(phase: WorkflowPhase): number {
  return PHASE_ORDER.indexOf(phase);
}

function commandCopy(
  command: LifecycleCommand,
  opts: {
    revisionActive: boolean;
    user: CurrentUser;
    job: JobCard;
    meetingDetails: MeetingDetails | null;
  },
): CommandCopy {
  const mandatoryFollowUp = requiresMandatoryFollowUpProposal(opts.job, opts.meetingDetails);
  const hasFollowUpOnApproval = mandatoryFollowUp || Boolean(opts.job.followUpProposal);
  switch (command) {
    case 'ACCEPT_ASSIGNMENT':
      return {
        label: 'İşi kabul et',
        consequence: 'İş “Kabul edildi” aşamasına alınacaktır.',
        successMessage: 'İş kabul edildi.',
      };
    case 'DECLINE_ASSIGNMENT':
      return {
        label: 'Görevi reddet',
        consequence: 'Görev “Atandı” durumunda kalacak; işi başka bir personele yönetici atayacaktır.',
        successMessage: 'Görev reddedildi. Yönetici bilgilendirildi.',
      };
    case 'RELEASE_ASSIGNMENT':
      return {
        label: 'Görevi geri bırak',
        consequence: 'İş yeniden “Atandı” aşamasına dönecek ve yönetici bilgilendirilecektir.',
        successMessage: 'Görev geri bırakıldı. Yönetici bilgilendirildi.',
      };
    case 'START':
      return {
        label: 'İşi başlat',
        consequence: 'İş “Uygulanıyor” aşamasına alınacaktır.',
        successMessage: 'İş uygulanmaya başladı.',
      };
    case 'SUBMIT_FOR_APPROVAL':
      return {
        label: opts.revisionActive ? 'Yeniden kontrole gönder' : 'Kontrole gönder',
        consequence: 'İş yönetici kontrolüne geçecek ve kontrol sona erene kadar kayıtlar düzenlenemeyecektir.'
          + (mandatoryFollowUp ? ' Takip işi planı zorunludur.' : ''),
        successMessage: 'İş yönetici kontrolüne gönderildi. Kontrol tamamlanana veya iş geri çekilene kadar kayıtlar düzenlenemez.',
        confirmation: {
          title: 'İşi kontrole göndermek üzeresiniz',
          details: [
            'İş “Yönetici kontrolünde” durumuna geçer',
            ...(mandatoryFollowUp ? ['Takip işi planı işle birlikte yöneticiye iletilir'] : []),
            'İş geçmişine kayıt ekler',
          ],
          confirmLabel: 'Kontrole gönder',
        },
      };
    case 'APPROVE':
      return {
        label: 'Kontrolü tamamla ve işi kapat',
        consequence: hasFollowUpOnApproval
          ? 'İş “Tamamlandı” durumuna geçecek, onaylanan takip işi planı bağlantılı yeni bir iş olarak oluşturulacaktır.'
          : 'İş “Tamamlandı” durumuna geçecek ve aktif iş listesinden kaldırılacaktır.',
        successMessage: hasFollowUpOnApproval
          ? 'İş tamamlandı ve takip işi planlandı.'
          : 'İş tamamlandı.',
        confirmation: {
          ...(hasFollowUpOnApproval
            ? APPROVE_CONFIRMATION
            : APPROVE_WITHOUT_FOLLOW_UP_CONFIRMATION),
          details: hasFollowUpOnApproval
            ? [...APPROVE_CONFIRMATION.details]
            : [...APPROVE_WITHOUT_FOLLOW_UP_CONFIRMATION.details],
        },
      };
    case 'REQUEST_REVISION':
      return {
        label: 'Düzeltme için personele geri gönder',
        consequence: 'İş personele geri dönecek; yeniden düzenlemeye başlamak için personelin işi devam ettirmesi gerekecektir.',
        successMessage: 'İş düzeltme için personele geri gönderildi.',
      };
    case 'WITHDRAW_FROM_APPROVAL':
      return {
        label: opts.user.role === 'STAFF' && opts.job.type !== 'SALE'
          ? 'Kontrolden geri çek ve düzenle'
          : 'Kontrolden geri çek',
        consequence: 'Kontrol sona erecek ve iş yeniden “Uygulanıyor” aşamasına alınacaktır; işlem geçmişi korunur.',
        successMessage: 'İş yönetici kontrolünden geri çekildi ve yeniden düzenlemeye açıldı.',
      };
    case 'RESUME':
      return {
        label: 'Düzeltmeye başla',
        consequence: 'İş yeniden “Uygulanıyor” aşamasına alınacak; tamamlandığında tekrar kontrole gönderilmesi gerekecektir.',
        successMessage: 'İş yeniden düzenlemeye açıldı. Tamamladığınızda tekrar kontrole gönderin.',
      };
    case 'CANCEL':
      return {
        label: 'İşi iptal et',
        consequence: 'İptal edilen iş yeniden açılamaz.',
        successMessage: 'İş iptal edildi.',
      };
  }
}

function transitionPresentation(
  command: LifecycleCommand,
  opts: {
    revisionActive: boolean;
    user: CurrentUser;
    job: JobCard;
    meetingDetails: MeetingDetails | null;
  },
): TransitionPresentation {
  const copy = commandCopy(command, opts);
  return {
    command,
    label: copy.label,
    consequence: copy.consequence,
    successMessage: copy.successMessage,
    ...(copy.confirmation ? { confirmation: copy.confirmation } : {}),
  };
}

function derivePhaseItems(
  status: JobCardStatus,
  lifecycle: JobLifecycleFacts,
): { currentPhase: WorkflowPhase | null; phaseItems: JobWorkflowPresentation['phaseItems'] } {
  const missingAcceptance = acceptanceMissing(lifecycle);

  if (status === 'CANCELLED' || status === 'INVALIDATED') {
    const sourceStatus = status === 'CANCELLED'
      ? lifecycle.cancelledFromStatus
      : lifecycle.invalidatedFromStatus ?? null;
    const sourcePhase = sourceStatus
      ? statusToPhase(sourceStatus)
      : null;
    if (!sourcePhase) {
      return {
        currentPhase: null,
        phaseItems: PHASE_ORDER.map((phase) => ({
          phase,
          label: phase === 'ACCEPTANCE' && missingAcceptance
            ? MISSING_ACCEPTANCE_LABEL
            : PHASE_LABELS[phase],
          state: phase === 'CREATED' ? 'complete' : 'upcoming',
        })),
      };
    }
    const frozen = phaseIndex(sourcePhase);
    return {
      currentPhase: sourcePhase,
      phaseItems: PHASE_ORDER.map((phase) => {
        const index = phaseIndex(phase);
        if (phase === 'ACCEPTANCE' && missingAcceptance && index < frozen) {
          return { phase, label: MISSING_ACCEPTANCE_LABEL, state: 'skipped' as const };
        }
        if (index < frozen) {
          return { phase, label: PHASE_LABELS[phase], state: 'complete' as const };
        }
        if (index === frozen) {
          return { phase, label: PHASE_LABELS[phase], state: 'attention' as const };
        }
        return { phase, label: PHASE_LABELS[phase], state: 'upcoming' as const };
      }),
    };
  }

  const currentPhase = statusToPhase(status)!;
  const current = phaseIndex(currentPhase);
  const attentionOnCurrent = status === 'REVISION_REQUESTED';

  return {
    currentPhase,
    phaseItems: PHASE_ORDER.map((phase) => {
      const index = phaseIndex(phase);
      if (phase === 'ACCEPTANCE' && missingAcceptance && index < current) {
        return { phase, label: MISSING_ACCEPTANCE_LABEL, state: 'skipped' as const };
      }
      if (index < current) {
        return { phase, label: PHASE_LABELS[phase], state: 'complete' as const };
      }
      if (index === current) {
        return {
          phase,
          label: PHASE_LABELS[phase],
          state: attentionOnCurrent ? 'attention' as const : 'current' as const,
        };
      }
      return { phase, label: PHASE_LABELS[phase], state: 'upcoming' as const };
    }),
  };
}

/**
 * JOB-010 recovery copy: what a closed offer leaves management to do. Null when
 * the offer still waits for an answer, or was withdrawn by an action that
 * already opened a newer offer.
 */
function closedOfferRecoveryDescription(offer: AssignmentOffer): string | null {
  const nextStep = 'yeni zaman belirleyin veya sorumlu personeli değiştirin.';
  switch (offer.state) {
    case 'DECLINED':
      return `Personel görevi reddetti; ${nextStep}`;
    case 'RELEASED':
      return `Personel görevi geri bıraktı; ${nextStep}`;
    case 'EXPIRED':
      return `Personel teklifi süresinde yanıtlamadı; ${nextStep}`;
    case 'WITHDRAWN':
      return offer.closeReason === 'PLANNED_WINDOW_PASSED'
        ? `Planlanan zaman geçti; ${nextStep}`
        : null;
    case 'OPEN':
    case 'ACCEPTED':
      return null;
  }
}

// The detail DTO hides internal close reasons. Describe the current offer,
// without inferring who withdrew it or whether a review is still active.
export function hasWithdrawnDeliveryOffer(job: JobCard): boolean {
  const offer = job.assignmentOffer;
  return job.status === 'NEW' && job.type === 'PRODUCT_DELIVERY'
    && offer?.state === 'WITHDRAWN' && offer.closeReason === null
    && offer.assignee.id === job.assignedTo;
}

function responsibilityFor(
  status: JobCardStatus,
  role: ExpectedRole,
  user: CurrentUser,
  job: JobCard,
  workflowContext: JobWorkflowContext,
  pairManagedCommand: LifecycleCommand | null,
): JobWorkflowPresentation['responsibility'] {
  const { lifecycle, allowedCommands } = workflowContext;
  const viewerIsAssignee = user.role === 'STAFF' && job.assignee.id === user.id;
  const viewerIsManagement = user.role === 'MANAGER' || user.role === 'ADMIN';
  const pairManaged = (description: string): JobWorkflowPresentation['responsibility'] => ({
    role,
    title: 'Şimdi sizden beklenen',
    description,
    consequence: null,
    submission: null,
  });
  const submissionFacts = (): JobWorkflowPresentation['responsibility']['submission'] => {
    if (status !== 'WAITING_APPROVAL') return null;
    return {
      actorName: lifecycle.submittedBy?.name?.trim() || null,
      at: lifecycle.submittedAt,
    };
  };

  switch (status) {
    case 'NEW': {
      const withdrawnDelivery = hasWithdrawnDeliveryOffer(job);
      if (withdrawnDelivery && viewerIsManagement && job.assignmentWindowApplies === undefined) {
        return {
          role: null,
          title: 'Teklif geri çekildi',
          description: 'Güncel kabul durumu doğrulanamadı.',
          consequence: null,
          submission: null,
        };
      }
      if (withdrawnDelivery && viewerIsManagement && job.assignmentWindowApplies) {
        return {
          role: 'MANAGEMENT',
          title: 'Karar sizde',
          description: 'Teklif geri çekildi. Teslimat planını gözden geçirin.',
          consequence: null,
          submission: null,
        };
      }
      if (withdrawnDelivery && viewerIsAssignee
        && job.assignmentOffer?.assignee.id === user.id
        && !allowedCommands.includes('ACCEPT_ASSIGNMENT')) {
        return {
          role: 'STAFF',
          title: 'Yönetici kararı bekleniyor',
          description: 'Teklif geri çekildi. Yeni teklif gelene kadar bu işi kabul edemezsiniz.',
          consequence: null,
          submission: null,
        };
      }
      // A closed offer leaves the next move with management: the plain
      // "waiting for Staff acceptance" line would be wrong.
      if (viewerIsManagement && job.assignmentOffer != null) {
        const recoveryDescription = closedOfferRecoveryDescription(job.assignmentOffer);
        if (recoveryDescription !== null) {
          return {
            role: 'MANAGEMENT',
            title: 'Karar sizde',
            description: recoveryDescription,
            consequence: null,
            submission: null,
          };
        }
      }
      if (viewerIsAssignee && (job.assignmentOffer?.state === 'DECLINED'
        || job.assignmentOffer?.state === 'RELEASED'
        || (job.assignmentOffer?.state === 'WITHDRAWN' && job.assignmentOffer.closeReason === 'PLANNED_WINDOW_PASSED'))) {
        return {
          role: 'STAFF',
          title: 'Yönetici kararı bekleniyor',
          description: 'Atama teklifi kapandı. Yöneticinizin yeni kararını bekleyin.',
          consequence: null,
          submission: null,
        };
      }
      if (job.assignmentOffer?.state === 'EXPIRED') {
        return viewerIsAssignee
          ? {
            role: 'STAFF',
            title: 'Atama teklifi süresi doldu',
            description: 'Atama teklifinin süresi doldu. Yöneticinin yeniden atama yapması bekleniyor.',
            consequence: null,
            submission: null,
          }
          : {
            role: 'STAFF',
            title: 'Atama teklifi yanıtlanmadı',
            description: 'Atama teklifi süresi dolduğu için yeniden atama yapılması gerekiyor.',
            consequence: null,
            submission: null,
          };
      }
      return viewerIsAssignee
        ? {
          role,
          title: 'Şimdi sizden beklenen',
          description: 'Atanan işi kabul ederek sorumluluğu alın.',
          consequence: null,
          submission: null,
        }
        : {
          role,
          title: 'Personel kabulü bekleniyor',
          description: 'Atanan personelin işi kabul etmesi bekleniyor.',
          consequence: null,
          submission: null,
        };
    }
    case 'ACCEPTED':
      if (!viewerIsAssignee) {
        return {
          role,
          title: 'Personelin başlatması bekleniyor',
          description: 'Atanan personelin işi başlatması bekleniyor.',
          consequence: null,
          submission: null,
        };
      }
      return {
        role,
        title: 'Şimdi sizden beklenen',
        description: !allowedCommands.includes('START') && job.scheduledAt && !job.earlyStartAuthorization && job.type !== 'SALE'
          ? 'Kabul ettiğiniz iş, planlanan başlangıç saatine yaklaştığında başlatılabilir.'
          : 'Kabul ettiğiniz işi uygulamak için başlatın.',
        consequence: null,
        submission: null,
      };
    case 'IN_PROGRESS':
      if (pairManagedCommand === 'SUBMIT_FOR_APPROVAL') {
        return pairManaged('Bu satış kaydı bağlı ziyaretle birlikte gönderilir. '
          + 'Ziyaret kartını açıp ziyareti kontrole gönderin.');
      }
      return viewerIsAssignee
        ? {
          role,
          title: 'Şimdi sizden beklenen',
          description: 'Gerekli kayıtları tamamlayıp işi yönetici kontrolüne gönderin.',
          consequence: null,
          submission: null,
        }
        : {
          role,
          title: 'Uygulama devam ediyor',
          description: 'Atanan personel kayıtları tamamlayıp yönetici kontrolüne gönderecek.',
          consequence: null,
          submission: null,
        };
    case 'REVISION_REQUESTED':
      if (pairManagedCommand === 'RESUME') {
        return {
          ...pairManaged('Bu satış kaydının düzeltmesi bağlı ziyaretle birlikte başlar. '
            + 'Ziyaret kartını açıp düzeltmeye başlayın.'),
          title: 'Düzeltme gerekiyor',
        };
      }
      return {
        role,
        title: 'Düzeltme gerekiyor',
        description: viewerIsAssignee
          ? 'Yönetici düzeltme istedi. Düzeltmeye başlayıp kayıtları güncelleyin.'
          : 'Düzeltme istendi. Atanan personelin düzeltmeye başlaması bekleniyor.',
        consequence: null,
        submission: null,
      };
    case 'WAITING_APPROVAL': {
      if (viewerIsManagement && pairManagedCommand === 'APPROVE') {
        return {
          ...pairManaged('Bu satış kaydı bağlı ziyaretle birlikte onaylanır. '
            + 'Onayı ziyaret kartından verin.'),
          title: 'Yönetici kontrolü',
          submission: submissionFacts(),
        };
      }
      return {
        role,
        title: viewerIsManagement ? 'Yönetici kontrolü' : 'Yönetici kontrolünde',
        description: viewerIsManagement
          ? 'Kayıtları inceleyip işi onaylayın veya düzeltme isteyin.'
          : 'İş yönetici kontrolüne gönderildi. Yönetici karar verene kadar bekleyin.',
        consequence: null,
        submission: submissionFacts(),
      };
    }
    case 'COMPLETED':
      return {
        role: null,
        title: 'Tamamlandı',
        description: 'İş yönetici kontrolünden geçerek tamamlandı.',
        consequence: null,
        submission: null,
      };
    case 'CANCELLED':
      return {
        role: null,
        title: 'İptal edildi',
        description: 'İş iptal edildi ve yeniden açılamaz.',
        consequence: null,
        submission: null,
      };
    case 'INVALIDATED':
      return {
        role: null,
        title: 'Geçersiz',
        description: 'Bu kayıt artık operasyonel akışta kullanılamaz ve yeniden açılamaz.',
        consequence: null,
        submission: null,
      };
  }
}

function preferredPrimaryCommand(
  status: JobCardStatus,
  type: JobCard['type'],
): LifecycleCommand | null {
  switch (status) {
    case 'NEW':
      return 'ACCEPT_ASSIGNMENT';
    case 'ACCEPTED':
      // SALE-002 Q1: a SALE submits straight from ACCEPTED. START captures a
      // location for a field interval a sale does not have; the IN_PROGRESS
      // state stays reachable as a secondary command for sales that do start.
      return type === 'SALE' ? 'SUBMIT_FOR_APPROVAL' : 'START';
    case 'IN_PROGRESS':
      return 'SUBMIT_FOR_APPROVAL';
    case 'REVISION_REQUESTED':
      return 'RESUME';
    case 'WAITING_APPROVAL':
      return 'APPROVE';
    default:
      return null;
  }
}

function viewerOwnsPrimary(
  status: JobCardStatus,
  user: CurrentUser,
  job: JobCard,
): boolean {
  const expected = expectedRoleForStatus(status);
  if (expected === 'STAFF') {
    return user.role === 'STAFF' && job.assignedTo === user.id;
  }
  if (expected === 'MANAGEMENT') {
    return isManagement(user);
  }
  return false;
}

export function isLifecycleCommandVisible(
  user: CurrentUser,
  status: JobCardStatus,
  assignedTo: string,
  command: LifecycleCommand,
): boolean {
  // JOB-010 release 2b: decline and release are Staff-assignee answers to an
  // assignment offer. The server enforces the same rule; this only decides
  // whether the control is offered.
  if (command === 'DECLINE_ASSIGNMENT' || command === 'RELEASE_ASSIGNMENT') {
    return user.role === 'STAFF' && assignedTo === user.id;
  }
  if (command !== 'START') return true;
  return status === 'ACCEPTED' && user.role === 'STAFF' && assignedTo === user.id;
}

export function scheduleFieldLabel(type: JobCard['type']): string {
  switch (type) {
    case 'PRODUCT_DELIVERY':
      return 'Planlanan teslim zamanı';
    case 'SALES_MEETING':
      return 'Planlanan görüşme zamanı';
    case 'GENERAL_TASK':
    case 'WEEKLY_REPORT':
    case 'SALE':
      return 'Planlanan zaman';
  }
}

function deriveScheduleEdit(
  job: JobCard,
  workflowContext: JobWorkflowContext,
): ScheduleEditPresentation | null {
  if (job.type === 'SALE') return null;
  // Backend rejects schedule mutations after START (JOB_NOT_EDITABLE).
  // Only offer the form while assignment-stage statuses can still accept them.
  if (!workflowContext.allowedActions.includes('EDIT_JOB_FIELDS')) return null;
  if (job.status !== 'NEW' && job.status !== 'ACCEPTED') return null;
  return {
    label: scheduleFieldLabel(job.type),
    optional: job.type === 'GENERAL_TASK',
  };
}

function deriveRecordEditAction(
  job: JobCard,
  user: CurrentUser,
  workflowContext: JobWorkflowContext,
): RecordEditPresentation | null {
  if (job.type === 'SALE') return null;
  const actions = workflowContext.allowedActions;
  if (job.type === 'SALES_MEETING' && actions.includes('WITHDRAW_AND_EDIT_JOB_FIELDS')) {
    const staffWording = user.role === 'STAFF';
    return {
      action: 'WITHDRAW_AND_EDIT_JOB_FIELDS',
      label: staffWording
        ? 'Kontrolden geri çek ve düzenle'
        : 'Kontrolden çıkar ve kayıtları düzenle',
      consequence: 'Kontrol sona erecek ve iş yeniden “Uygulanıyor” aşamasına alınacaktır. '
        + 'Değişiklikler işi onaylamaz veya tamamlamaz; işin tekrar kontrole gönderilmesi gerekir.',
      confirmation: {
        title: staffWording
          ? 'Kontrolden geri çek ve düzenle'
          : 'Kontrolden çıkar ve kayıtları düzenle',
        details: [
          'Yönetici kontrolünü sona erdirir',
          'İşi yeniden “Uygulanıyor” aşamasına alır',
          'İşi onaylamaz veya tamamlamaz',
          'Değişikliklerden sonra yeniden kontrole gönderim gerektirir',
        ],
        confirmLabel: staffWording
          ? 'Geri çek ve düzenle'
          : 'Kontrolden çıkar ve düzenle',
      },
    };
  }
  if (actions.includes('EDIT_JOB_FIELDS') && job.type === 'SALES_MEETING') {
    return {
      action: 'EDIT_JOB_FIELDS',
      label: 'Görüşmeyi düzenle',
      consequence: 'Görüşme bilgileri düzenlenecektir.',
    };
  }
  if (
    actions.includes('EDIT_JOB_FIELDS')
    && job.type === 'PRODUCT_DELIVERY'
    && (job.status === 'NEW' || job.status === 'ACCEPTED')
    && user.role !== 'STAFF'
  ) {
    return {
      action: 'EDIT_JOB_FIELDS',
      label: 'Sorumlu personeli değiştir',
      consequence: 'Teslimin sorumlu personeli değiştirilecektir.',
    };
  }
  if (
    actions.includes('EDIT_JOB_FIELDS')
    && job.type === 'GENERAL_TASK'
  ) {
    return {
      action: 'EDIT_JOB_FIELDS',
      label: 'Görevi düzenle',
      consequence: 'Görev bilgileri düzenlenecektir.',
    };
  }
  return null;
}

function deriveTransitions(
  job: JobCard,
  user: CurrentUser,
  workflowContext: JobWorkflowContext,
  revisionActive: boolean,
  hideWithdraw: boolean,
  meetingDetails: MeetingDetails | null,
): {
  primaryTransition: TransitionPresentation | null;
  secondaryTransitions: TransitionPresentation[];
} {
  const opts = { revisionActive, user, job, meetingDetails };
  const allowed = workflowContext.allowedCommands.filter((command) => {
    if (hideWithdraw && command === 'WITHDRAW_FROM_APPROVAL') return false;
    return isLifecycleCommandVisible(user, job.status, job.assignedTo, command);
  });

  let primary: TransitionPresentation | null = null;
  if (viewerOwnsPrimary(job.status, user, job)) {
    const preferred = preferredPrimaryCommand(job.status, job.type);
    if (preferred && allowed.includes(preferred)) {
      primary = transitionPresentation(preferred, opts);
    }
  }

  const secondaryCommands = allowed.filter((command) => command !== primary?.command);
  const withoutCancel = secondaryCommands.filter((command) => command !== 'CANCEL');
  const ordered = allowed.includes('CANCEL') && secondaryCommands.includes('CANCEL')
    ? [...withoutCancel, 'CANCEL' as const]
    : withoutCancel;

  return {
    primaryTransition: primary,
    secondaryTransitions: ordered.map((command) => transitionPresentation(command, opts)),
  };
}

export function deriveJobWorkflowPresentation(
  input: DeriveJobWorkflowPresentationInput,
): JobWorkflowPresentation {
  const { job, user, workflowContext } = input;
  const { lifecycle } = workflowContext;
  const revisionActive = isRevisionActive(lifecycle);
  const { currentPhase, phaseItems } = derivePhaseItems(job.status, lifecycle);
  const expectedRole = expectedRoleForStatus(job.status);
  const recordEditAction = deriveRecordEditAction(job, user, workflowContext);
  const scheduleEdit = deriveScheduleEdit(job, workflowContext);
  const hideWithdraw = recordEditAction?.action === 'WITHDRAW_AND_EDIT_JOB_FIELDS';
  const { primaryTransition, secondaryTransitions } = deriveTransitions(
    job, user, workflowContext, revisionActive, hideWithdraw, input.meetingDetails,
  );

  const isTerminal = job.status === 'COMPLETED'
    || job.status === 'CANCELLED'
    || job.status === 'INVALIDATED';
  // A waiting declaration cannot be submitted again. Its disabled submit
  // requirement does not describe the already accepted submission.
  const submittedDeclaration = job.status === 'WAITING_APPROVAL' && workflowContext.submissionReadiness?.draftReadiness;
  const requirements = isTerminal || submittedDeclaration
    ? []
    : (workflowContext.submissionReadiness?.items ?? []).map((item) => ({
      ...item,
      label: requirementLabels[item.code],
    }));

  let terminalState: JobWorkflowPresentation['terminalState'] = null;
  if (job.status === 'COMPLETED') terminalState = 'COMPLETED';
  if (job.status === 'CANCELLED') terminalState = 'CANCELLED';
  if (job.status === 'INVALIDATED') terminalState = 'INVALIDATED';
  let terminalDetails: JobWorkflowPresentation['terminalDetails'] = null;
  if (job.status === 'COMPLETED') {
    terminalDetails = {
      kind: 'COMPLETED',
      actorName: lifecycle.approvedBy?.name?.trim() || null,
      at: lifecycle.approvedAt,
    };
  }
  if (job.status === 'CANCELLED') {
    terminalDetails = {
      kind: 'CANCELLED',
      actorName: lifecycle.cancelledBy?.name?.trim() || null,
      at: lifecycle.cancelledAt,
      reason: lifecycle.cancelReason?.trim() || null,
      sourceStatus: lifecycle.cancelledFromStatus,
      sourceLabel: lifecycle.cancelledFromStatus
        ? jobStatusLabels[lifecycle.cancelledFromStatus]
        : null,
      cycleEndReasonLabel: lifecycle.followUpCycleEndReason
        ? followUpCycleEndReasonLabels[lifecycle.followUpCycleEndReason]
        : null,
    };
  }
  if (job.status === 'INVALIDATED') {
    const invalidatedFromStatus = lifecycle.invalidatedFromStatus ?? null;
    terminalDetails = {
      kind: 'INVALIDATED',
      actorName: lifecycle.invalidatedBy?.name?.trim() || null,
      at: lifecycle.invalidatedAt ?? null,
      reasonCode: lifecycle.invalidationReasonCode ?? null,
      sourceStatus: invalidatedFromStatus,
      sourceLabel: invalidatedFromStatus
        ? jobStatusLabels[invalidatedFromStatus]
        : null,
    };
  }

  const responsibility = responsibilityFor(
    job.status, expectedRole, user, job, workflowContext, input.pairManagedCommand ?? null,
  );
  if (primaryTransition) {
    responsibility.consequence = primaryTransition.consequence;
  }

  return {
    currentPhase,
    phaseItems,
    revisionLoop: terminalState === null && revisionActive
      ? {
        active: true,
        returnedFrom: 'REVIEW',
        returnedTo: 'EXECUTION',
        reason: lifecycle.revisionReason,
        actorName: lifecycle.revisionRequestedBy?.name?.trim() || null,
        at: lifecycle.revisionRequestedAt,
      }
      : null,
    responsibility,
    requirements,
    recordEditAction,
    scheduleEdit,
    primaryTransition,
    secondaryTransitions,
    terminalState,
    terminalDetails,
  };
}

const COMPACT_ORDINAL: Record<JobCardStatus, CompactWorkflowSummary['ordinal']> = {
  NEW: 1,
  ACCEPTED: 2,
  IN_PROGRESS: 3,
  REVISION_REQUESTED: 3,
  WAITING_APPROVAL: 4,
  COMPLETED: 5,
  CANCELLED: null,
  INVALIDATED: null,
};

export function deriveCompactWorkflowSummary(input: {
  job: { status: JobCardStatus };
  user: CurrentUser;
}): CompactWorkflowSummary {
  const { status } = input.job;
  return {
    ordinal: COMPACT_ORDINAL[status],
    total: 5,
    label: jobStatusLabels[status],
    attention: status === 'REVISION_REQUESTED',
    expectedRole: expectedRoleForStatus(status),
  };
}
