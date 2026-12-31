"""Turn real Orca speech events into allowlisted IDs. No utterances are stored or printed."""
import os
import pty
import re
import signal
import subprocess

TERMS = {
    "move-choice": "Bu takibi öne al", "implant": "İmplant kontrolü",
    "training": "Eğitim kontrolü", "move-action": "Takibi öne al",
    "move-field": "Yeni görüşme zamanı", "reaccept": "yeniden kabul",
    "conflict": "başka bir planı bulunuyor", "receipt": "Takip öne alındı",
    "sale-open-staff": "Kontrole gönder", "sale-title": "Klinik implant seti",
    "sale-delivery": "Teslim işi aç", "sale-open-manager": "Kontrolü tamamla ve işi kapat",
    "sale-confirm": "İşi onayla, takip ve teslim işlerini aç",
}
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
        match = re.search(r"SPEECH OUTPUT: '(.*?)' \{", line.decode("utf-8", errors="replace"))
        if match:
            # 'ready' means the engine actually emitted an utterance. No role,
            # account, address, login value, free text or identifier is retained.
            safe = ["ready", *(key for key, term in TERMS.items() if term in match[1])]
            print(" ".join(safe), file=out)
