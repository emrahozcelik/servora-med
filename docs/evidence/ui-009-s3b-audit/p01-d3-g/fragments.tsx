import { useEffect, useState } from 'react';
import { AppShell } from '/src/AppShell';
import { AssignmentTransferAction } from '/src/jobs/AssignmentTransferForm';
import { ManagementChangeRequestPanel } from '/src/jobs/ChangeRequests';
import { FollowUpProposalSection } from '/src/jobs/FollowUpProposalSection';
import { SalePairGuidanceNotice } from '/src/jobs/SalePairPanels';

function D3Fragment({ user }) {
  const name = location.pathname.split('/').at(-1);
  const [job, setJob] = useState(null);
  useEffect(() => {
    if (name === 'transfer' || name === 'change') {
      void fetch('/api/job-cards/50000000-0000-4000-8000-000000000501')
        .then(response => response.json()).then(setJob);
    }
  }, [name]);
  let fragment = null;
  if (name === 'transfer' && job) {
    fragment = <AssignmentTransferAction job={job} disabled={false} primary
      onTransfer={async () => {}} onRefresh={async () => true} />;
  }
  if (name === 'change' && job) {
    fragment = <ManagementChangeRequestPanel job={job}
      loadLinkedJobs={async () => { throw new Error('Müşterinin işleri yüklenemedi.'); }} />;
  }
  if (name === 'follow-up') {
    fragment = <FollowUpProposalSection mode="staff" draft={null} origin={null}
      evaluation={null} assigneeName={user.name} allowTypeEdit={false}
      inlineError={null} onChange={() => {}} loadError="Takip önerisi alınamadı."
      onRetrySuggestion={() => {}} />;
  }
  if (name === 'sale-pair') {
    fragment = <SalePairGuidanceNotice guidance={{
      message: 'Bu işlem için bağlı ziyaret kaydını açın.',
      targetId: '50000000-0000-4000-8000-000000000503',
      targetLabel: 'Ziyaret kartını aç',
    }} />;
  }
  return <AppShell user={user} pendingSignOut={false} onSignOut={() => {}}>
    <main className="workspace" data-job-detail={name === 'transfer' ? 'true' : undefined}>{fragment}</main>
  </AppShell>;
}
