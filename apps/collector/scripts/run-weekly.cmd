@echo off
cd /d "C:\Projetos\senadotracker\apps\collector"
npx tsx src\scheduler-runner.ts weekly >> logs\task-wrapper-weekly.log 2>&1
