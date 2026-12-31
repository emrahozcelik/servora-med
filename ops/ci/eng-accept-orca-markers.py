"""Turn real Orca speech events into allowlisted IDs. No utterances are stored or printed."""
import os
import pty
import re
import signal
import subprocess

TERMS = {
    "move-choice": "Bu takibi öne al", "implant": "İmplant kontrolü",
    "training": "Eğitim kontrolü",
    "move-field": "Yeni görüşme zamanı", "reaccept": "yeniden kabul",
    "conflict": "başka bir planı bulunuyor", "receipt": "Takip öne alındı",
    "sale-open-staff": "Kontrole gönder", "sale-title": "Klinik implant seti",
    "sale-delivery": "Teslim işi aç", "sale-open-manager": "Kontrolü tamamla ve işi kapat",
    "sale-confirm": "İşi onayla, takip ve teslim işlerini aç",
}


HEADING = re.compile(r"\b(?:heading|başlık)\s+(?:düzey|level|seviye)\s+2\b", re.I)
BUTTON = re.compile(r"\b(?:push button|button|düğme|buton)\b", re.I)


def diagnostic_markers(utterance):
    # Counts for post-failure diagnosis only. Never substitute a generic
    # label or standalone role (or two independent events) for a pass.
    tags = []
    if "Takibi öne al" in utterance:
        tags.append("diag-label")
    if HEADING.search(utterance):
        tags.append("diag-heading")
    if BUTTON.search(utterance):
        tags.append("diag-button")
    return tags


def markers(utterance):
    tags = [key for key, term in TERMS.items() if term in utterance]
    # Same visible label; require its semantic role in this SAME utterance.
    # Page transitions, focus assertions or a bare label cannot stand in for speech.
    if utterance.startswith("Takibi öne al "):
        if HEADING.search(utterance):
            tags.append("move-heading")
        if BUTTON.search(utterance):
            tags.append("move-submit")
    return tags


def event_tags(line):
    # Count focus gains logged by Orca separately from speech. Only a parsed
    # utterance can set readiness or contribute a semantic marker.
    if "OBJECT EVENT: object:state-changed:focused " in line:
        return ["diag-focus"] if re.search(r"\(1, \d+, ", line) else []
    if "SPEECH OUTPUT:" not in line:
        return []
    match = re.search(r"SPEECH OUTPUT: '(.*?)' \{", line)
    if not match:
        return ["diag-prefix"]
    return ["diag-prefix", "ready", *markers(match[1]), *diagnostic_markers(match[1])]


def main():
    master, slave = pty.openpty()
    reader = subprocess.Popen(["orca", "--debug-file", os.ttyname(slave), "-u",
                               os.path.join(os.environ["ENG_PRIVATE"], "orca-profile")],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


    def stop(_sig, _frame):
        reader.terminate()
        try:
            reader.wait(timeout=4)
        except subprocess.TimeoutExpired:
            reader.kill()
            reader.wait()
        raise SystemExit


    signal.signal(signal.SIGTERM, stop)
    with os.fdopen(master, "rb") as stream, open(os.environ["ENG_ORCA_MARKERS"], "x", buffering=1) as out:
        for line in stream:
            safe = event_tags(line.decode("utf-8", errors="replace"))
            if safe:
                print(" ".join(safe), file=out)


if __name__ == "__main__":
    main()
