import { SignalGlyph } from '../ui/signal-icons';

export const PAST_MEETING_PENDING_BADGE_LABEL = 'Geçmiş görüşme · Sonuç kaydı bekleniyor';

export function PastMeetingPendingBadge({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <span
      className="past-meeting-pending-badge"
      data-past-meeting-pending-badge="true"
    >
      <SignalGlyph
        name="timeline-info"
        className="past-meeting-pending-badge-icon"
        size={13}
      />
      {PAST_MEETING_PENDING_BADGE_LABEL}
    </span>
  );
}
