@echo off
rem Disparado pelo Windows Task Scheduler. So este wrapper e especifico de SO -- a logica real mora em scheduler-runner.ts.
cd /d "C:\Projetos\senadotracker\apps\collector"
npx tsx src\scheduler-runner.ts daily >> logs\task-wrapper-daily.log 2>&1
