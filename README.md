# Flowtone 1.5

A Chrome study timer with a live vocal and instrumental mixer. The AI separator is bundled and runs on your computer. You can mix audio, use the timer and hear device announcements without a Gemini key.

## Install or update

1. Extract the ZIP. On a first install, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and choose the folder containing `manifest.json`. Use desktop Chrome 120 or newer.
2. If Flowtone is already installed, close its studio, copy the extracted files into the **same extension folder**, including the entire `neural` folder, then click **Reload** on the extension card. Avoid installing a duplicate. Expect version **1.5.0**. Re-enable the extension if Chrome asks about the new playback controls.
3. Refresh your music and study tabs after reloading the extension. Pin Flowtone. Click the pin to see the timer, elapsed study and break time for this run. **Pause focus**, **Pause break** or **Resume** controls the timer. **Show Mini** opens the on-page timer without touching audio. **Mix this tab** or **Alt + Shift + U** explicitly connects the current page and opens Mini. If the page blocks the overlay, the studio opens instead.
4. Drag Mini by its name. The minus icon collapses it. The diagonal arrow opens the studio in the same window. The corner icon goes fullscreen on the current page. Closing Mini leaves the timer and audio running. To stop them, reset the timer and disconnect sources in the studio.

## Close, restart and resume

- Start a run explicitly. A timer continues across tab changes and minimized Chrome windows. Close the last normal or popup window to pause. Opening Chrome again, checking the pin and restoring Studio leave the timer paused. **Resume** continues with the remaining time. A scheduled start is cleared after shutdown or a detected long interruption. An explicit stop time still ends the session.
- While a run is in progress the worker requests a checkpoint every 30 seconds. Visible controls can confirm time more frequently. If Chrome exits before its window-close event can be saved, the last confirmed checkpoint wins. A short final stretch may be missing, usually under 30 seconds if alarms were on time. A gap over 65 seconds or a backward system clock triggers a conservative auto-pause. Short sleep inside the same running Chrome session may be counted. Delayed alarms can also pause an open browser.
- Chrome being open cannot establish whether you are studying. Use **Pause** in the pin menu or **Alt + Shift + P** when stepping away. Manual pauses are tracked separately. Offline time and time waiting for a manual resume after recovery are excluded. Flowtone does not monitor typing or browsing to infer attention.
- Updating from 1.4 keeps the earlier completed rounds and the last verifiable action. The previous version did not checkpoint the current interval. Review old saved totals using the steps below. Updating in place preserves the local history.

## Quick start

Type **focus minutes** in Mini or the studio and press Enter or Start. Editing this value automatically plans breaks outside your requested focus time. For instance, 120 minutes gives three 40-minute rounds with two 10-minute breaks. The large digits show the current round. The preview shows when you will finish. The one-field planner runs locally. For a detailed plan, use the stopwatch in the studio sidebar or press **S**.

The moon icon sets a one-time local bedtime. A time that already passed means tomorrow. The current clock and time left until bed are available in Mini, normal view and fullscreen. Bedtime stays due when reached and does not silence audio or end the session. Clear or change it with the moon. Use the separate session cutoff for an automatic stop.

The palette offers **Tide, Iris, Ember, Glacier and Noir**. In Mini, click the palette to cycle. In the studio, click it to select. Your theme persists locally.

The rounded player strip stays under the timer in both fullscreen views. Previous, play/pause and next target the connected page in Mini, or the most recently connected player in the studio. In the studio, the music note returns to the source. Click the song title or list icon to manage sources. Sliders open the mixer. Use **Instrumental** to reduce vocals and **Vocals** to reduce the backing.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Alt + Shift + U | Connect this tab and show Mini |
| Alt + Shift + S | Open the studio |
| Alt + Shift + P | Start, pause or resume the timer in Chrome |
| Space / N / Shift + R | Toggle timer / skip interval / reset |
| F / Esc | Enter or leave fullscreen / dismiss |
| B / T | Bedtime / themes |
| K / M | Play or pause the song / mute the mix |
| Shift + Left / Right | Previous / next track |
| H | Study summary in the studio or today's totals in Mini |
| E | Set the remaining minutes of this focus or break |
| + / − | Add or remove one minute from the current interval |
| S / A / V / ? | Session / mixer / voice / shortcut guide in the studio |

Change conflicting browser shortcuts at `chrome://extensions/shortcuts`. Local keys work when the studio or Mini has focus. Click the panel background first. Text fields keep their typing controls. A website can reserve its own keyboard events.

## Study summary

Open the chart icon in the sidebar or press **H**. The sidebar works in fullscreen too. Switch between **Day**, **Week** (Monday to Sunday), **Month** and **All time**. Use the arrows or click the date to move through the calendar. Select a day in a longer report to see its sessions. The download icon exports the selected period as a local CSV of daily counts and seconds. Mini shows only today's totals.

- **Study time** and **Break time** include active intervals up to now. Pauses are separate. A reset or skip keeps only the time actually elapsed. A zero-length skip adds no break.
- A **session** is one timer run with positive focus time. Each completed study interval is also counted as a round. A break counts once when time has been spent on it. Durations are split across local midnight, while counts belong to the day the session or break started.
- Finished and reset runs stay in this Chrome profile. The local summary contains timestamps and numbers. It excludes topics, keys and audio. The current timer can carry over from an older installation, but runs already cleared in earlier versions cannot be recovered. Uninstalling removes extension storage.

### Correct an old session

Press **H** in Studio, choose **Day**, then select the affected date and the pencil on the saved run. Enter the actual study minutes, break minutes, manual pause minutes, completed rounds and number of breaks. For exactly one completed 40-minute round with no rest, enter **40, 0, 0, 1, 0** respectively. Save totals. Reopen the entry for **Restore original**. Correct each affected date separately for a run spanning midnight. The original timestamp and timer log remain intact. For an active or paused run, reset it first to archive the elapsed time.

## Volume and voice

**Mixer → Normalize output** starts on. One linked stereo gain adjusts the combined sound after the selected parts, EQ, stereo width, pulse, echo, connected tabs, imported files and soundscapes. Quiet material receives up to 4× gain. The music target is about 0.09 RMS before master volume. A final peak curve rounds off large spikes. Master volume, mute, quieter breaks and music fading under speech remain in control. Output leveling stays independent of the presets.

**Fill silent solos** is optional and starts off to preserve separation. When a selected solo is missing for a sustained interval this can quietly blend in some of the other part, then fade it out on return. Normalization alone cannot make an absent part audible. When both parts are silent, the output stays silent.

Gemini announcements are measured before playback, including cached clips. The extension uses active speech level and peaks to match the recent mix, fades speech in and lowers music during the cue. Both use the same master control. The voice slider trims speech further. With no music a quiet reference level is used. Chrome device speech has its own audio path, so it follows the master and voice settings with a low volume cap. Exact loudness can vary by installed voice and audio hardware. Start with low device volume and use **Save & test**.

## Get a cleaner mix

| Control | When to use it |
| --- | --- |
| Studio HQ · Dual AI | Default. Open-Unmix HQ and two Spleeter networks work together locally. About 58.5 MB of model files. Allow roughly 2.1 seconds of audio delay plus device latency. |
| Mini · Spleeter | Two compact Spleeter networks, 22.9 MB combined. Same buffering, less computation. Try this if the HQ indicator shows CPU busy. |
| Leak reduction | Starts at 60%. Increase towards 80–90% for stubborn bleed on either solo output. Turn it down if vocals sound thin or instrument attacks disappear. The setting has no audible effect with both levels equal and a flat mix. |
| Fast · video | For lectures or video where synchronization matters. A stereo center estimate adds roughly 46 ms. Centered instruments can follow the voice, especially in mono audio. |
| Original | Restore flat levels, EQ and effects. Both parts remain time-aligned in the selected mode. |
| Deep focus | Lower voice and high frequencies and apply a soft pulse. |
| Sources → Mix your own stems | Play two aligned files you own with fully independent levels, bypassing estimation. |

**AI is an estimate.** Reverb, harmonies and instruments sharing a singer's frequencies may still bleed between outputs. **CPU busy** means some blocks used the synchronized fast estimate. Try fewer tabs. **Fast fallback** means the local model could not start. Check that all files were extracted, reload Flowtone and reconnect. Switching AI / Fast can briefly change timing.

- Choose **Mix this tab** in the pin menu on each additional web tab you want to mix. The same settings follow subsequent tracks on a connected tab. A different site or browser restart may require reconnecting. Use **Sources** to manage tabs. **Sources → Disconnect all sources** disconnects all inputs and restores normal playback. Closing the studio alone can leave playback and timers running.
- The track buttons look for controls on YouTube, YouTube Music, Spotify Web and SoundCloud. Other sites can expose a standard audio/video element or labeled track buttons. If a command is unavailable, use the original player. Seeking on web tabs stays in that player. Desktop apps and music playing on another device are outside the capture path. Protected or restricted streams may be silent. Disconnect and try a permitted source if no signal appears.
- **Sources → Play an audio file** supports Chrome-decodable audio including MP3 and WAV. Local files replace connected web tabs and use the bottom player. Each file is limited to 90 MB. Long files can consume significant memory.
- In **Audio settings → Mixer**, change levels, EQ and stereo width. Double-click a slider to reset it. **Save** stores up to ten named mixes, including the separation mode, cleanup setting and texture.
- **Soundscapes** contains Shore, Mist and Ember. Select the active tile again to stop it, especially when comparing solo outputs. **Create / export** uses a few seconds of level, brightness and dynamics to shape locally generated stereo noise. Export produces a one-minute stereo WAV of fresh ambience with pulse. The export excludes your input audio and coach.
- **Effects** contains the visualizer, pulse and echo controls. Press **F** for full screen, **M** for mix mute and **Space** for the timer with the studio background focused.

## Regular study breaks

Click the stopwatch in the sidebar (**S**) or the topic under the timer. Type one study topic or comma-separated topics for successive rounds. The app uses regular timed breaks. There is no revision schedule.

| Preset | Focus time | Rest time | Total |
| --- | --- | --- | --- |
| 40 / 10 | Four 40-minute rounds | Two 10-minute short breaks and one 20-minute long break | 3 h 20 min |
| 3 h | Three 40-minute rounds and one 20-minute finish | Two 10-minute short breaks and one 20-minute long break | 3 h |
| 6 h | Seven 40-minute rounds | Four 10-minute short breaks and two 20-minute long breaks | 6 h |

- By default, **3 h** and **6 h** include breaks. Choose **Study time only** to put the breaks outside your target, or **Uninterrupted** for a single continuous countdown. The preview shows both study and elapsed time.
- Two short breaks are followed by a long one. There is no trailing break. **Edit intervals** lets you change focus, short and long breaks, the number of rounds and long-break frequency before starting or mid-session. Choose at least two rounds for breaks. Change a 40-minute focus interval to 30 after 12 minutes of study, and 18 minutes remain. Completed intervals stay intact. A shortened final round is retained when only the breaks change.
- To edit only the current interval, use **Time left** or **E**, enter the remaining minutes and confirm. In Mini use the check mark. **+** and **−** adjust one minute at a time. This also works while paused. Skip to end an interval early. Scheduled cutoffs stay in effect. Changing time does not trigger another Gemini request.
- **Suggest breaks** uses the entered topic, local start time and goal. With a saved key this sends one request to Gemini. With no key or a failed request, a local rule suggests intervals. The app checks the durations and fits them to your goal. Review the preview before pressing **Save session**. Preset buttons work without requests.
- **Clock & break audio** lets you schedule a start and latest finish. A time that has passed rolls forward to its next occurrence. Waiting and a hard cutoff mute the mix. Reset releases a cutoff. You can lower, silence or keep music during breaks, pause and normal completion. The player may keep advancing.
- During a session the timer shows focus time against the goal, time on breaks and time paused. Click the stopwatch or the topic and open **Session details** for finished intervals, skips and cutoffs. A skip counts only time elapsed. Pausing freezes the current interval. The log covers the current session only and clears when you reset or start a new one. It measures confirmed timer time with Chrome open.
- Keep Chrome running for timely announcements. The clock uses real deadlines and Chrome alarms. Recovery is silent. Skipping while paused keeps the next interval paused.

## Voice, Gemini and privacy

Click your profile initial in the studio sidebar or press **V**. Under **Gemini API key**, optionally enter a key from [Google AI Studio](https://aistudio.google.com/apikey) and save. The planner works with a saved key even if the voice is off. Choose **Gemini TTS** and **Hinglish**. Leave **Personalize each phase with Gemini** enabled. Press **Save & test** for a voice sample. This sample does not pre-generate future reminders. The default name, Prashant, is editable. The device option uses a local English voice if available and otherwise a chime.

- The key defaults to browser-session storage. Keeping it after Chrome closes is optional and stores it unencrypted in this Chrome profile. **Remove key** and **Clear voice cache** are separate actions.
- **Suggest breaks** makes a separate, user-requested call. It sends the topic, local start time, duration and goal type. This suggests a schedule for you to review. Coaching follows the saved schedule.
- With a key, voice on and personalization enabled, one Gemini text request runs at the start of each new focus or break and at completion. It includes name, language, topics, local clock, targets, current and next subject, focus, break, pause and skip history, and the previous cue. The app provides the actual break number and duration. Gemini adds a short action suited to this stage. No future phase is requested in advance. Pausing, resuming or ticking the clock makes no new coaching request.
- **Gemini TTS** requests speech only after the cue text is ready. It sends the text, voice and delivery settings. Previously cached audio can be reused. **Device** uses the local voice. With personalization enabled it can still use Gemini for text. Switch personalization off to use local wording. **Off** disables both automatic requests.
- A three-hour default plan has eight announcements including the finish, so it can use eight text calls and up to eight speech calls. The six-hour plan has fourteen announcements. API charges may apply. Requests set `store: false`. Zero master volume, zero voice level or mute suppresses new automatic API requests. Mute stays set across offscreen audio restarts within this browser session. The last 24 distinct speech clips may be cached locally. If the API fails, Flowtone can use local reminders and device speech.
- No microphone or blanket website access. The scripting permission displays the isolated Mini panel after a toolbar action and sends playback commands to connected tabs on request. Mini receives timer and audio display values plus today's totals on request. It cannot read the key or individual session records. Live audio stays in memory for processing, with temporary local cache entries for file imports. No source audio, tab titles or browsing history go to Gemini. Local settings and timer state persist across sessions.
- The [model and runtime notices](neural/NOTICE.md) describe bundled assets. All extension code is local. Google’s Gemini endpoint is the sole remote API host.

## Quick checks in Chrome

1. Click the icon on a study page, choose **Show Mini** and enter 120. Start, pause, resume, then skip. The first break should show 10 minutes. Open the studio to verify the same timer.
2. Choose bedtime. Press F. Check the local clock, countdown and rounded player strip. Change a theme and check that the timer keeps running.
3. Connect a permitted web player, click play/pause twice, test next and previous, then choose a solo preset. Compare with Original. Disconnect from Sources to restore normal audio.
4. With your own key, test speech in the profile. A short custom session lets you verify the transition to a spoken break without waiting a full round.

5. Close the last Chrome window during a focus interval. Reopen Chrome after a few minutes. The popup should offer **Resume** with the last saved time. Check **H** for your daily total.
6. Review the audit and reproduction steps in [bugs.txt](bugs.txt).

## Tests

Run `node --test tests/*.test.mjs` using Node 24. No dependency installation is needed. These tests cover window closure, cold startup, late alarms, restoring history, interval edits, midnight and reset accounting, summary export, stereo normalization, voice limits, timer transitions, break suggestions, incremental coach requests, player controls, audio routing and model-independent checks with simulated Chrome and API responses.

For an optional, reproducible signal comparison, run `node tests/compare.mjs` for HQ or `node tests/compare.mjs --mini` for Mini with FFmpeg including the flite filter. It uses synthesized speech, stationary test tones and pulses, with no network or external music. On this fixture HQ at 60% improved both outputs compared to Mini and Fast. For stereo, vocal / backing SI-SDR in dB was 1.27 / 2.01 in Fast, 4.15 / 7.86 in Mini and 4.48 / 9.24 in HQ. Higher values indicate less interference and distortion on this test. This check does not predict performance on every track.

[Chrome tab capture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture) · [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output) · [Gemini speech](https://ai.google.dev/gemini-api/docs/speech-generation)
