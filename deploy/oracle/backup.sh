#!/bin/sh
# Runs in the backup container: one dump a day, the last 14 kept.
while true; do
  day=$(date +%F)
  if pg_dump -h db -U moncompagnon -Fc moncompagnon > "/backups/moncompagnon-$day.dump.tmp"; then
    mv "/backups/moncompagnon-$day.dump.tmp" "/backups/moncompagnon-$day.dump"
    echo "backup ok $(date)"
  else
    echo "backup FAILED $(date)"
  fi
  # Dumps older than 14 days only, named by this script.
  find /backups -maxdepth 1 -name 'moncompagnon-*.dump' -mtime +14 -exec rm -f {} +
  sleep 86400
done
