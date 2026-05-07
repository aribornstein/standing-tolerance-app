# Stand Strong Tracker — 21-Day Plan

A static mobile-first web app for improving standing tolerance from a 5-minute starting point to a 60-minute goal.

## What's included

- 21-day compressed plan from 5 minutes to 60 minutes
- Timer with progress ring
- Screen wake lock during active sessions when supported by the browser
- “I need to sit or lean” button
- Selectable plan rows for repeating or backing up to a different session day
- Session history stored locally in your browser
- Tags for easy / okay / hard / dizzy / pain
- Notes field
- JSON export
- Offline/PWA support

## iOS screen sleep behavior

The app requests the browser Screen Wake Lock API while a session timer is actively running and releases it when the session is paused, finished, or saved. On iOS this works only in supported Safari/PWA contexts and may require the app to stay visible in the foreground.

## 21-day plan

Day 1: 5 min  
Day 2: 7 min  
Day 3: 9 min  
Day 4: 6 min easy  
Day 5: 12 min  
Day 6: 15 min  
Day 7: 18 min  
Day 8: 12 min easy  
Day 9: 22 min  
Day 10: 25 min  
Day 11: 28 min  
Day 12: 20 min easy  
Day 13: 32 min  
Day 14: 35 min  
Day 15: 40 min  
Day 16: 28 min easy  
Day 17: 45 min  
Day 18: 50 min  
Day 19: 35 min easy  
Day 20: 55 min  
Day 21: 60 min  

## Progression rules

- If it feels okay: move forward.
- If you finish but discomfort is high: repeat the same target.
- If you sit or lean early: next session should be 70–80% of what you completed, then rebuild.
- If you mark a session as did not complete or sat/leaned early, the app logs it but keeps you on the same session day.
- Use small movements: soft knees, weight shifts, foot repositioning, glute squeezes, and occasional calf raises.


## Missed-day handling

The app treats this as 21 training sessions, not necessarily 21 calendar days.

- 1 day missed: continue with the next planned session.
- 2 days missed: repeat your last completed target.
- 3–5 days missed: restart at 70–80% of your last completed session.
- 1+ week missed: restart at 50–60% of your best recent session.

The timer target shown on the home screen is adjusted automatically when a gap is detected.
