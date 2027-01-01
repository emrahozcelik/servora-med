import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';

import type { AppConfig } from './config.js';
import { resolveTrustProxyOption } from './config.js';
import { toErrorResponse } from './errors/index.js';
import { healthRoutes } from './modules/health/routes.js';
import {
  alwaysOkReadiness,
  type BackupHealthReadinessPort,
  type HealthReadinessPort,
} from './modules/health/service.js';
import { oldCredentialSentinelHash, v2CredentialSentinelHash } from './modules/auth/crypto.js';
import { AuthService } from './modules/auth/service.js';
import type { AuthRepository } from './modules/auth/repository.js';
import { authRoutes } from './modules/auth/routes.js';
import { AppError } from './errors/index.js';
import type { JobCardRepository } from './modules/job-cards/repository.js';
import type { JobHistoryReadPort } from './modules/job-cards/history-port.js';
import type { WeeklyReportHistoryReadPort } from './modules/weekly-reports/history-port.js';
import { weeklyReportRoutes } from './modules/weekly-reports/routes.js';
import { JobCardService } from './modules/job-cards/service.js';
import { InterventionQueueService } from './modules/job-cards/intervention-queue.js';
import { PostgresInterventionQueueReader } from './modules/job-cards/intervention-queue-repository.js';
import { InterventionHistoryService } from './modules/job-cards/intervention-history.js';
import { PostgresInterventionHistoryReader } from './modules/job-cards/intervention-history-repository.js';
import { InterventionTrackingService } from './modules/job-cards/intervention-tracking.js';
import { PostgresInterventionTrackingReader } from './modules/job-cards/intervention-tracking-repository.js';
import { InterventionOperationsReportService } from './modules/job-cards/intervention-operations-report.js';
import { PostgresInterventionOperationsReportReader } from './modules/job-cards/intervention-operations-report-repository.js';
import { OutcomeService } from './modules/job-cards/outcome-service.js';
import { readEngDecision } from './modules/installation-modules/eng-rollout.js';
import type { EngRoutes } from './eng-runtime.js';
import { jobCardRoutes } from './modules/job-cards/routes.js';
import { requireAuthentication, requirePasswordChanged } from './modules/auth/middleware.js';
import { referenceRoutes } from './modules/job-cards/reference-routes.js';
import type { PeopleRepository } from './modules/people/repository.js';
import { PostgresStaffOffboardingService } from './modules/people/offboarding.js';
import { PeopleService } from './modules/people/service.js';
import { peopleRoutes } from './modules/people/routes.js';
import { AuthCredentialAdministration } from './modules/auth/admin-ports.js';
import type { CrmRepository } from './modules/crm/repository.js';
import { CrmService } from './modules/crm/service.js';
import { crmRoutes } from './modules/crm/routes.js';
import { duplicateRoutes } from './modules/crm/duplicate-routes.js';
import { DuplicateRegisterService } from './modules/crm/duplicate-register-service.js';
import { DuplicateComparisonService } from './modules/crm/duplicate-service.js';
import { PostgresDuplicateReadRepository } from './modules/crm/duplicate-repository.js';
import { PostgresDuplicateReviewRepository } from './modules/crm/duplicate-review-repository.js';
import { DuplicateReviewService } from './modules/crm/duplicate-review-service.js';
import type { ProductRepository } from './modules/products/repository.js';
import { ProductService } from './modules/products/service.js';
import { productRoutes } from './modules/products/routes.js';
import type { ReportReadSnapshot, ReportsReadModel } from './modules/reports/ports.js';
import { ReportsService } from './modules/reports/service.js';
import { reportsRoutes } from './modules/reports/routes.js';
import type {
  RealtimeEventPublisher,
} from './modules/realtime/event-bus.js';
import type {
  RealtimeService,
} from './modules/realtime/service.js';
import {
  realtimeRoutes,
} from './modules/realtime/routes.js';
import type { NotificationRepository } from './modules/notifications/repository.js';
import { NotificationService } from './modules/notifications/service.js';
import { notificationRoutes } from './modules/notifications/routes.js';
import type { ReverseGeocoder } from './modules/job-cards/reverse-geocoder.js';
import type { ReverseGeocodingQuotaGuard } from './modules/geocoding/reverse-geocoding-quota.js';
import type { WebPushRepository } from './modules/web-push/repository.js';
import { WebPushService } from './modules/web-push/service.js';
import { webPushRoutes } from './modules/web-push/routes.js';
import type { WebPushDispatcher } from './modules/web-push/dispatcher.js';
import { createDispatcher } from './modules/web-push/dispatcher.js';
import { createWebPushSender } from './modules/web-push/sender.js';
import { buildPushPayload, buildPushTopic } from './modules/web-push/payload.js';
import type { OverviewReadModel } from './modules/overview/repository.js';
import { OverviewService } from './modules/overview/service.js';
import { overviewRoutes } from './modules/overview/routes.js';
import { moduleGate } from './modules/installation-modules/gate.js';
import { legacyModuleValues } from './modules/installation-modules/takeover.js';
import { outcomePrerequisites } from './modules/job-cards/outcome-admission.js';
import {
  PostgresModuleStateReader,
  readModuleEnabledOrFalse,
  staticModuleStateReader,
  type ModuleStateReader,
} from './modules/installation-modules/state.js';
import { PostgresOperatorRepository } from './modules/operator/repository.js';
import { OperatorService } from './modules/operator/service.js';
import { operatorRoutes } from './modules/operator/routes.js';
import type { CalendarRepository } from './modules/calendar/repository.js';
import { CalendarService } from './modules/calendar/service.js';
import { calendarRoutes } from './modules/calendar/routes.js';
import type { CalendarReminderWorker } from './modules/calendar/reminder-worker.js';
import type { OverdueBreachScanner } from './modules/job-cards/overdue-breach-scanner.js';
import type { OverdueReminderWorker } from './modules/job-cards/overdue-reminder-worker.js';
import type { AssignmentOfferExpiryWorker } from './modules/job-cards/assignment-offer-expiry-worker.js';
import type { LatenessAlertWorker } from './modules/job-cards/lateness-alert-worker.js';
import { MessagingService } from './modules/messaging/service.js';
import { PostgresMessagingRepository } from './modules/messaging/repository.js';
import { messagingRoutes } from './modules/messaging/routes.js';
import type { StaffConfidentialNotesRepository } from './modules/staff-confidential-notes/repository.js';
import { StaffConfidentialNotesService } from './modules/staff-confidential-notes/service.js';
import { staffConfidentialNotesRoutes } from './modules/staff-confidential-notes/routes.js';
import { randomUUID } from 'node:crypto';

import { buildConnectionTestKey } from './modules/backup/object-keys.js';
import {
  CloudflareR2Storage,
  R2_CONNECTION_TEST_TIMEOUT_MS,
  type R2ErrorClass,
} from './modules/backup/r2.js';
import type { BackupRepository } from './modules/backup/repository.js';
import { PostgresBackupRepository } from './modules/backup/repository.js';
import { BackupService } from './modules/backup/service.js';
import { backupRoutes } from './modules/backup/routes.js';
import type { DataManagementReadModel } from './modules/data-management/repository.js';
import { PostgresDataManagementRepository } from './modules/data-management/repository.js';
import { DataManagementService } from './modules/data-management/service.js';
import { dataManagementRoutes } from './modules/data-management/routes.js';

export const LOGGER_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.currentPassword',
  'req.body.newPassword',
  'req.body.temporaryPassword',
  'req.body.token',
  'req.body.sessionToken',
  'req.body.locationCapture',
  'req.body.followUpInstructions',
  'req.body.endpoint',
  'req.body.keys',
  'req.body.payload',
  'req.body.vapidSubject',
  'req.body.vapidPublicKey',
  'req.body.vapidPrivateKey',
  'webPush.endpoint',
  'webPush.keys',
  'webPush.payload',
  'webPush.vapidSubject',
  'webPush.vapidPublicKey',
  'webPush.vapidPrivateKey',
  'req.body.body',
  'backupR2.accessKeyId',
  'backupR2.secretAccessKey',
  'config.backupR2.accessKeyId',
  'config.backupR2.secretAccessKey',
];

export type AppDependencies = {
  authRepository?: AuthRepository;
  jobCardRepository?: JobCardRepository;
  engRoutes?: EngRoutes;
  jobHistoryReadPort?: JobHistoryReadPort;
  weeklyReportHistoryReadPort?: WeeklyReportHistoryReadPort;
  peopleRepository?: PeopleRepository;
  crmRepository?: CrmRepository;
  productRepository?: ProductRepository;
  reportReadSnapshot?: ReportReadSnapshot;
  reportsRepository?: ReportsReadModel;
  healthReadiness?: HealthReadinessPort;
  backupHealthReadiness?: BackupHealthReadinessPort;
  realtimeService?: RealtimeService;
  realtimePublisher?: RealtimeEventPublisher;
  notificationRepository?: NotificationRepository;
  reverseGeocoder?: ReverseGeocoder;
  reverseGeocodingQuotaGuard?: ReverseGeocodingQuotaGuard;
  webPushRepository?: WebPushRepository;
  webPushDispatcher?: WebPushDispatcher;
  overviewRepository?: OverviewReadModel;
  calendarRepository?: CalendarRepository;
  calendarReminderWorker?: CalendarReminderWorker;
  /**
   * OVR-3 clock-only breach scanner. Optional: present only when
   * `OVERDUE_SCANNER_ENABLED=true` was configured, so the process never starts
   * a background incident writer implicitly.
   */
  overdueBreachScanner?: OverdueBreachScanner;
  /**
   * OVR-4 automatic reminder / escalation worker. Optional: present only
   * when `OVERDUE_REMINDER_ENABLED=true` was configured, so the process
   * never starts a background notification writer implicitly.
   */
  overdueReminderWorker?: OverdueReminderWorker;
  /**
   * JOB-010 release 2b assignment offer expiry / reminder worker. Optional:
   * present only when `JOB_ASSIGNMENT_WINDOW_ENABLED=true`, so the process
   * never starts a background assignment writer implicitly.
   */
  assignmentOfferExpiryWorker?: AssignmentOfferExpiryWorker;
  /**
   * OVR-6 lateness alert worker. Optional: present only when
   * `LATENESS_ALERTS_ENABLED=true` was configured, so the process never starts
   * a background notification writer implicitly.
   */
  latenessAlertWorker?: LatenessAlertWorker;
  staffConfidentialNotesRepository?: StaffConfidentialNotesRepository;
  backupRepository?: BackupRepository;
  dataManagementRepository?: DataManagementReadModel;
  /**
   * Runtime module state (MOD-002). Defaults to a `PostgresModuleStateReader`
   * when `pool` is present; without a pool (in-memory unit tests) it falls back
   * to a static reader built from `config.capabilities.overviewDashboard`.
   */
  moduleStateReader?: ModuleStateReader;
  /** Optional Pino destination for tests that capture serialized log lines. */
  loggerDestination?: NodeJS.WritableStream;
  pool?: import('pg').Pool;
};

export function buildLoggerOptions(
  config: AppConfig,
  destination?: NodeJS.WritableStream,
) {
  return {
    level: config.logLevel,
    redact: LOGGER_REDACT_PATHS,
    ...(destination ? { stream: destination } : {}),
  };
}

export async function buildApp(config: AppConfig, dependencies: AppDependencies = {}) {
  if (config.actionScopedGeolocationEnabled && !dependencies.reverseGeocoder) {
    throw new Error(
      'ACTION_SCOPED_GEOLOCATION_ENABLED requires a configured reverse geocoder',
    );
  }

  const app = Fastify({
    trustProxy: resolveTrustProxyOption(config.trustedProxy),
    logger: buildLoggerOptions(config, dependencies.loggerDestination),
  });

  await app.register(cookie);
  await app.register(cors, { origin: config.corsOrigin, credentials: true });
  await app.register(rateLimit, { global: false });

  app.addHook('onRequest', async (request) => {
    if (
      config.nodeEnv === 'production' &&
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      request.headers.origin !== config.corsOrigin
    ) {
      throw new AppError('INVALID_ORIGIN', 403, 'İstek kaynağına izin verilmiyor.');
    }
  });

  app.setErrorHandler((error, request, reply) => {
    const response = toErrorResponse(error);
    if (response.statusCode >= 500) {
      request.log.error({ err: error }, 'Unhandled request error');
    }
    return reply.code(response.statusCode).send(response.body);
  });

  await app.register(healthRoutes, {
    prefix: '/api/health',
    readiness: dependencies.healthReadiness ?? alwaysOkReadiness,
    releaseSha: config.releaseSha,
    backupReadiness: dependencies.backupHealthReadiness,
  });
  const outcomeReady = outcomePrerequisites(config);
  const moduleStateReader: ModuleStateReader = dependencies.moduleStateReader
    ?? (dependencies.pool
      ? new PostgresModuleStateReader(dependencies.pool)
      : staticModuleStateReader(legacyModuleValues(config.capabilities, config)));
  if (dependencies.authRepository) {
    // Warm BOTH KDF-class sentinels BEFORE the app can serve any request.
    // Deriving either lazily on the first login would make that one request
    // pay an extra scrypt derivation while later logins do not — which
    // re-creates a timing distinction on the first login after every process
    // start / restart / deploy. `buildApp` is awaited before the server calls
    // `listen()`, so both always complete before any HTTP login request can
    // arrive. The one-time startup KDF cost is intentional.
    await oldCredentialSentinelHash();
    await v2CredentialSentinelHash();
    const authService = new AuthService(dependencies.authRepository, config.sessionTtlSeconds);
    await app.register(authRoutes, {
      prefix: '/api/auth',
      authService,
      config,
      moduleStateReader,
    });
    const authenticate = requireAuthentication(authService);
    const passwordChanged = requirePasswordChanged();
    const authenticateDomain = async (...args: Parameters<typeof authenticate>) => {
      await authenticate(...args);
      await passwordChanged(...args);
    };
    if (dependencies.jobCardRepository) {
      const jobCardService = new JobCardService(
        dependencies.jobCardRepository,
        undefined,
        dependencies.realtimePublisher,
        {
          enabled: config.actionScopedGeolocationEnabled,
          reverseGeocoder: dependencies.reverseGeocoder,
          quotaGuard: dependencies.reverseGeocodingQuotaGuard,
          submitLocationWarningDistanceMeters: config.submitLocationWarningDistanceMeters,
          submitLocationMaxReliableAccuracyMeters: config.submitLocationMaxReliableAccuracyMeters,
        },
        { enabled: config.webPush.enabled },
        {
          enabled: config.capabilities?.calendar ?? false,
          reminderLeadMinutes: config.calendarReminderLeadMinutes ?? 30,
        },
        { intentTtlMs: config.lifecycleIntentTtlMs },
        { enabled: config.assignmentWindow?.enabled === true },
        { enabled: config.saleDeliveryAttempts?.enabled === true },
        outcomeReady,
      );
      await app.register(jobCardRoutes, {
        ...dependencies.engRoutes,
        prefix: '/api/job-cards',
        service: jobCardService,
        outcomes: dependencies.pool ? new OutcomeService(dependencies.pool,
          outcomeReady,
          dependencies.jobCardRepository, jobCardService, dependencies.realtimePublisher, config.webPush.enabled,
          config.lifecycleIntentTtlMs) : undefined,
        authenticate: authenticateDomain,
        interventionQueue: dependencies.pool
          ? new InterventionQueueService(new PostgresInterventionQueueReader(dependencies.pool))
          : undefined,
        interventionHistory: dependencies.pool
          ? new InterventionHistoryService(new PostgresInterventionHistoryReader(dependencies.pool))
          : undefined,
        interventionOperationsReport: dependencies.pool
          ? new InterventionOperationsReportService(new PostgresInterventionOperationsReportReader(dependencies.pool))
          : undefined,
        interventionTracking: dependencies.pool
          ? new InterventionTrackingService(new PostgresInterventionTrackingReader(dependencies.pool))
          : undefined,
      });
      await app.register(weeklyReportRoutes, {
        admission: dependencies.engRoutes?.admission,
        prefix: '/api/job-cards',
        service: jobCardService,
        authenticate: authenticateDomain,
      });
      // JOB-010 release 2b: the expiry / reminder worker is a clock-only
      // system producer. It shares the process lifecycle so shutdown waits for
      // an active iteration instead of cutting a transaction mid-write. It is
      // constructed only when the activation flag is on.
      if (dependencies.assignmentOfferExpiryWorker) {
        app.addHook('onReady', () => {
          dependencies.assignmentOfferExpiryWorker!.start();
        });
        app.addHook('onClose', async () => {
          await dependencies.assignmentOfferExpiryWorker!.stop();
        });
      }
      await app.register(referenceRoutes, {
        prefix: '/api/reference',
        service: jobCardService,
        authenticate: authenticateDomain,
      });
    }
    if (dependencies.peopleRepository && dependencies.reportsRepository) {
      await app.register(peopleRoutes, {
        prefix: '/api',
        service: new PeopleService(
          dependencies.peopleRepository,
          new AuthCredentialAdministration(),
          dependencies.reportsRepository,
          dependencies.jobHistoryReadPort,
          dependencies.weeklyReportHistoryReadPort,
        ),
        authenticate: authenticateDomain,
        jobHistoryReadPort: dependencies.jobHistoryReadPort,
        weeklyReportHistoryReadPort: dependencies.weeklyReportHistoryReadPort,
        offboardingService: dependencies.pool
          ? new PostgresStaffOffboardingService(
            dependencies.pool,
            dependencies.realtimeService,
            undefined,
            { enabled: config.assignmentWindow?.enabled === true },
            { enabled: config.capabilities?.calendar ?? false },
            dependencies.realtimePublisher,
          )
          : undefined,
      });
    }
    if (dependencies.reportsRepository && dependencies.reportReadSnapshot) {
      await app.register(reportsRoutes, {
        prefix: '/api/reports',
        service: new ReportsService(
          dependencies.reportsRepository,
          dependencies.reportReadSnapshot,
        ),
        authenticate: authenticateDomain,
      });
    }
    if (dependencies.overviewRepository) {
      const messagingReadPort = dependencies.pool
        ? new PostgresMessagingRepository(dependencies.pool)
        : undefined;

      await app.register(overviewRoutes, {
        prefix: '/api/overview',
        service: new OverviewService(
          moduleStateReader,
          dependencies.overviewRepository,
          dependencies.reportsRepository,
          undefined,
          config.capabilities?.calendar ?? false,
          messagingReadPort,
        ),
        authenticate: authenticateDomain,
      });
    }
    if (dependencies.calendarRepository) {
      await app.register(calendarRoutes, {
        prefix: '/api/calendar',
        service: new CalendarService(
          config.capabilities?.calendar ?? false,
          dependencies.calendarRepository,
        ),
        authenticate: authenticateDomain,
      });
      if (
        config.capabilities?.calendar
        && dependencies.calendarReminderWorker
      ) {
        app.addHook('onReady', () => {
          dependencies.calendarReminderWorker!.start();
        });
        app.addHook('onClose', async () => {
          await dependencies.calendarReminderWorker!.stop();
        });
      }
      // OVR-3: system producer, no fabricated user and no HTTP surface. It
      // shares the process lifecycle so shutdown waits for an active
      // iteration instead of cutting a transaction mid-write.
      if (dependencies.overdueBreachScanner) {
        app.addHook('onReady', () => {
          dependencies.overdueBreachScanner!.start();
        });
        app.addHook('onClose', async () => {
          await dependencies.overdueBreachScanner!.stop();
        });
      }
      // OVR-4: notification side effects share the process lifecycle so
      // shutdown waits for an active iteration instead of cutting a
      // transaction mid-write.
      if (dependencies.overdueReminderWorker) {
        app.addHook('onReady', () => {
          dependencies.overdueReminderWorker!.start();
        });
        app.addHook('onClose', async () => {
          await dependencies.overdueReminderWorker!.stop();
        });
      }
      // OVR-6: the lateness alert worker follows the same discipline; it is
      // constructed only when LATENESS_ALERTS_ENABLED is true.
      if (dependencies.latenessAlertWorker) {
        app.addHook('onReady', () => {
          dependencies.latenessAlertWorker!.start();
        });
        app.addHook('onClose', async () => {
          await dependencies.latenessAlertWorker!.stop();
        });
      }
    }
    if (dependencies.crmRepository) {
      await app.register(crmRoutes, {
        prefix: '/api',
        service: new CrmService(dependencies.crmRepository, dependencies.jobHistoryReadPort),
        authenticate: authenticateDomain,
        jobHistoryReadPort: dependencies.jobHistoryReadPort,
      });
      if (config.duplicateComparison?.enabled) {
        if (!dependencies.pool) throw new Error('Duplicate comparison requires the CRM PostgreSQL pool');
        await app.register(duplicateRoutes, {
          prefix: '/api', authenticate: authenticateDomain,
          service: new DuplicateComparisonService(new PostgresDuplicateReadRepository(dependencies.pool), config.duplicateComparison.keyring),
          reviewService: new DuplicateReviewService(new PostgresDuplicateReviewRepository(dependencies.pool, config.duplicateComparison.keyring)),
          registerService: new DuplicateRegisterService(new PostgresDuplicateReadRepository(dependencies.pool), config.duplicateComparison.keyring),
        });
      }
    }
    if (dependencies.productRepository) {
      await app.register(productRoutes, {
        prefix: '/api',
        service: new ProductService(dependencies.productRepository),
        authenticate: authenticateDomain,
      });
    }
    if (dependencies.realtimeService) {
      await app.register(realtimeRoutes, {
        prefix: '/api/realtime',
        service: dependencies.realtimeService,
        authenticate: authenticateDomain,
      });
      // OVR-3 production outage (2026-09-18): a hijacked SSE stream keeps
      // server.close() waiting on the socket indefinitely, so app.close()
      // hung until the shutdown guard force-exited with code 1 — before ANY
      // onClose hook (scanner/calendar/web-push workers) could run. preClose
      // runs BEFORE connection draining: it is the hook Fastify provides for
      // removing server-blocking state. Ordinary in-flight HTTP requests are
      // still drained gracefully afterwards.
      app.addHook('preClose', async () => {
        dependencies.realtimeService!.close();
      });
    }
    if (dependencies.notificationRepository) {
      await app.register(notificationRoutes, {
        prefix: '/api/notifications',
        service: new NotificationService(
          dependencies.notificationRepository,
          dependencies.realtimePublisher,
          undefined,
          dependencies.pool,
          async () => (
            await readModuleEnabledOrFalse(moduleStateReader, 'MESSAGING', app.log)
              ? []
              : ['conversation']
          ),
        ),
        authenticate: authenticateDomain,
      });
    }
    if (dependencies.webPushRepository) {
      await app.register(webPushRoutes, {
        prefix: '/api/web-push',
        service: new WebPushService(config.webPush, dependencies.webPushRepository),
        authenticate: authenticateDomain,
      });

      if (config.webPush.enabled) {
        const wd =
          dependencies.webPushDispatcher ??
          createDispatcher(
            {},
            {
              repository: dependencies.webPushRepository,
              sender: createWebPushSender({
                subject: config.webPush.vapidSubject!,
                publicKey: config.webPush.vapidPublicKey!,
                privateKey: config.webPush.vapidPrivateKey!,
              }),
              buildPayload: buildPushPayload,
              topicBuilder: buildPushTopic,
              readMessagingEnabled: async () => {
                const row = await moduleStateReader.read('MESSAGING');
                if (!row) throw new Error('Installation module state row for MESSAGING is missing');
                return row.enabled;
              },
              onError: (error) => {
                app.log.error({ err: error }, 'Web push delivery failed');
              },
            },
          );

        app.addHook('onReady', () => {
          wd.start();
        });
        app.addHook('onClose', async () => {
          await wd.stop();
        });
      }
    }
    if (dependencies.pool) {
      await app.register(messagingRoutes, {
        prefix: '/api/messaging',
        service: new MessagingService(
          dependencies.pool,
          dependencies.realtimePublisher,
        ),
        authenticate: authenticateDomain,
        gate: moduleGate(moduleStateReader, 'MESSAGING'),
      });
    }
    if (dependencies.staffConfidentialNotesRepository) {
      await app.register(staffConfidentialNotesRoutes, {
        prefix: '/api',
        service: new StaffConfidentialNotesService(
          dependencies.staffConfidentialNotesRepository,
          dependencies.realtimePublisher,
        ),
        authenticate: authenticateDomain,
      });
    }
    if (dependencies.dataManagementRepository || dependencies.pool) {
      await app.register(dataManagementRoutes, {
        prefix: '/api/admin',
        service: new DataManagementService(
          dependencies.dataManagementRepository
            ?? new PostgresDataManagementRepository(dependencies.pool!),
        ),
        authenticate: authenticateDomain,
      });
    }
    // Backup admin API: gated on the domain capability flag. BR1 is metadata
    // foundation only; BR2–BR4 execution secrets are NOT required to start.
    if (dependencies.pool && config.capabilities?.backup) {
      const backupRepository = dependencies.backupRepository
        ?? new PostgresBackupRepository(dependencies.pool);
      const r2 = config.backupR2;
      const r2Configured = Boolean(
        r2.accountId && r2.accessKeyId && r2.secretAccessKey && r2.bucket && r2.instanceId,
      );
      const storageProbe = r2Configured
        ? async () => {
            const storage = new CloudflareR2Storage({
              config: {
                accountId: r2.accountId!,
                accessKeyId: r2.accessKeyId!,
                secretAccessKey: r2.secretAccessKey!,
                bucket: r2.bucket!,
              },
              signal: AbortSignal.timeout(R2_CONNECTION_TEST_TIMEOUT_MS),
            });
            try {
              const result = await storage.testConnection(
                buildConnectionTestKey(r2.instanceId!, randomUUID()),
              );
              if (result.ok) return { ok: true } as const;
              switch (result.errorClass as R2ErrorClass) {
                case 'AUTH': return { ok: false, errorClass: 'AUTH' } as const;
                case 'NOT_FOUND':
                case 'PRECONDITION_FAILED': return { ok: false, errorClass: 'CONFIG' } as const;
                case 'OBJECT_TOO_LARGE': return { ok: false, errorClass: 'CONFIG' } as const;
                case 'TRANSPORT': return { ok: false, errorClass: 'TRANSPORT' } as const;
                case 'SERVICE': return { ok: false, errorClass: 'SERVICE' } as const;
                default: return { ok: false, errorClass: 'UNKNOWN' } as const;
              }
            } finally {
              storage.destroy();
            }
          }
        : async () => ({ ok: false, errorClass: 'CONFIG' as const });
      await app.register(backupRoutes, {
        prefix: '/api/admin',
        service: new BackupService(backupRepository, undefined, {
          enabled: r2Configured,
          bucketAlias: r2.bucketAlias,
          prefix: 'production/',
        }),
        authenticate: authenticateDomain,
        storageProbe,
      });
    }
  }

  if (dependencies.pool) {
    // The operator login shares the customer fixed-work KDF; both sentinels
    // must be warm before the first request (memoized, so a repeat is free).
    await oldCredentialSentinelHash();
    await v2CredentialSentinelHash();
    await app.register(operatorRoutes, {
      prefix: '/api/operator',
      engRollout: dependencies.engRoutes ? () => readEngDecision(dependencies.pool!) : undefined,
      service: new OperatorService(
        new PostgresOperatorRepository(dependencies.pool),
        moduleStateReader,
      ),
      config,
    });
  }

  return app;
}
