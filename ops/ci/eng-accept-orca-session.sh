#!/usr/bin/env bash
# Called only inside eng-accept-v1.sh's private Xvfb, D-Bus, HOME and Xauthority.
set -euo pipefail
umask 077
[[ "${ENG_ACCEPT_SUITE:-}" == orca-move || "${ENG_ACCEPT_SUITE:-}" == orca-pair ]]
[[ "$HOME" == "$ENG_PRIVATE/home" && "$XAUTHORITY" == "$ENG_PRIVATE/xauth" ]]
[[ "$ENG_ORCA_MARKERS" == "$ENG_PRIVATE/markers-$ENG_ACCEPT_SUITE" && -n "${DBUS_SESSION_BUS_ADDRESS:-}" ]]
voice="$ENG_PRIVATE/speech-$ENG_ACCEPT_SUITE"
mkdir -m 700 "$voice" "$voice/logs" "$voice/conf"
export SPEECHD_ADDRESS="unix_socket:$voice/voice.sock"
printf 'AudioOutputMethod "alsa"\nAudioALSADevice "null"\nAddModule "espeak-ng" "sd_espeak-ng" "espeak-ng.conf"\nDefaultModule espeak-ng\n' > "$voice/conf/speechd.conf"
speech-dispatcher -s -t 0 -c unix_socket -S "$voice/voice.sock" -C "$voice/conf" -L "$voice/logs" -P "$voice/pid" >/dev/null 2>&1 &
speech=$!
stop_reader() {
  if [[ -n "${reader:-}" ]]; then kill "$reader" 2>/dev/null || :; wait "$reader" || :; fi
  kill "$speech" 2>/dev/null || :
  wait "$speech" || :
}
trap stop_reader EXIT
for _ in {1..100}; do [[ -S "$voice/voice.sock" ]] && break; sleep .12; done
test -S "$voice/voice.sock"
for prop in IsEnabled ScreenReaderEnabled; do
  gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus \
    --method org.freedesktop.DBus.Properties.Set org.a11y.Status "$prop" '<true>' >/dev/null
done
/usr/bin/python3 ops/ci/eng-accept-orca-markers.py & reader=$!
for _ in {1..160}; do
  kill -0 "$reader"
  if grep -qw ready "$ENG_ORCA_MARKERS" 2>/dev/null; then break; fi
  sleep .2
done
grep -qw ready "$ENG_ORCA_MARKERS"
printf 'ORCA environment version=%s locale=%s\n' "$(dpkg-query -W -f='${Version}' orca)" "$LC_ALL"
bash web/scripts/eng-accept-pg17.sh
