#!/bin/bash
# Watchdog: single-instance (flock), run converter, restart on crash, log exits.
cd /home/temp/_CODE/DPWH_NEP_API/DA_FMR_DATA
exec 9>convert.lock
if ! flock -n 9; then
  echo "$(date +%H:%M:%S) another instance holds convert.lock; exiting" >> convert.log
  exit 0
fi
echo "=== watchdog start $(date '+%F %H:%M:%S') pid=$$ ===" >> convert.log
for attempt in $(seq 1 20); do
  echo "=== attempt $attempt $(date +%H:%M:%S) ===" >> convert.log
  python3 -u convert_geoagri_to_parquet.py >> convert.log 2>&1
  rc=$?
  n=$(ls geoagri_national_pq/*.parquet 2>/dev/null | wc -l)
  echo "=== attempt $attempt exit=$rc parts=$n/16 $(date +%H:%M:%S) ===" >> convert.log
  if [ "$n" -ge 16 ]; then echo "ALL DONE $(date '+%F %H:%M:%S')" >> convert.log; exit 0; fi
  if [ $rc -eq 0 ] && [ "$n" -lt 16 ]; then
    # converter exits 0 only when all regions done; partial + rc=0 = skip-everything bug
    echo "clean exit but only $n parts; retrying after 10s" >> convert.log
    sleep 10
  fi
  sleep 5
done
echo "gave up after 20 attempts $(date '+%F %H:%M:%S')" >> convert.log
