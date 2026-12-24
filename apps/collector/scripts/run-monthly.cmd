@echo off
cd /d "C:\Projetos\senadotracker\apps\collector"
npx tsx src\scheduler-runner.ts monthly >> logs\task-wrapper-monthly.log 2>&1
