# Does the listener stay with the speaker?

A cue succeeds when someone understands the missing connection **and** follows the next point. Seeing a definition, tapping a button and feeling confident are each incomplete measures.

## What the replay tells us

The automated replay in [listeningReplay.test.ts](tests/listeningReplay.test.ts) exercises the timed cues used in Focus and Room display. It simulates transcript arrival, phrase detection and note streaming. Every condition retained all 97 completed notes over 515.762 seconds. The default Cards view pauses timed cues.

For a manual check, choose **Focus** before **Try a conversation** to follow the original 25-passage English and Mandarin talk. To inspect the cards at your own pace, choose **Load full transcript instantly** on the welcome screen or under **Samples** when input has stopped.

| Setting | Cues shown | Offers skipped | Shortest gap |
| --- | ---: | ---: | ---: |
| Off | 0 | 25 | — |
| Essential | 17 | 8 | 20.13 s |
| Balanced | 25 | 0 | 13.46 s |
| More | 25 | 0 | 13.46 s |

Balanced averaged 2.9 cues a minute. More reached the same count because this script offers one cue per passage. At Balanced the median simulated delay from the last word of a phrase appearing in the transcript to cue selection was 495 ms, with 625 ms at the 90th percentile. Those delays come from playback timers. They cannot predict microphone latency or whether someone understood anything.

A separate [stress test](tests/listener.test.ts) supplies one eligible phrase every second for a minute. Off shows zero, Essential three, Balanced five and More twelve. This verifies the upper limits even when the extractor offers far too much help.

## Pilot with listeners

1. Recruit people with different topic familiarity, preferred languages and reliance on captions. Ask privately which terms they already know. Let them use their usual glasses, font zoom and hearing accommodations.
2. Prepare matched, unfamiliar clips of 45–90 seconds with slides and natural speech. Mark one moment of possible confusion, the exact last words needed to resolve it, and a distinct following claim in each clip. Include at least one clip where the speaker immediately supplies the explanation.
3. On personal devices, compare captions alone, **Cards**, **Focus** with cues **Off** and **Focus** with **Balanced** cues. Match the captions-only recording to the Focus layout with assistance hidden. Hold the explanation language constant within each comparison. For projection, compare **Room display** with cues Off and Balanced. Keep caption accuracy and audio identical. Rotate clip assignments and condition order across listeners so each person hears each passage only once.
4. Include a projected talk and a personal screen where feasible. Record approximate viewing distance, rendered letter height, cue wrapping and device. Check whether the entire cue fits at the back of the room. Ask people which words they had to look away from the slide to read. Avoid treating a CSS width or an English reading rate as a universal limit.
5. After each clip, hide the transcript and collect short private answers. Ask what the confusing phrase referred to, then ask what the speaker claimed next. Ask which moment they would have been reluctant to interrupt for, when they felt caught up and whether a cue felt distracting, wrong or late. Avoid requiring public questions or visible reactions.
6. Score each answer correct or incorrect using a key written before testing. Report how often **both** answers were correct, each question separately, and results by language, familiarity and device. Keep participant feedback anonymous. The app does not record these outcomes.

### Sample clip for the moderator

> We scheduled the update before the holiday rush. It passed on the test server, but production was already near capacity. That left very little headroom. So we rolled it out to one region first. We’ll decide on the next region after Friday’s traffic report.

- A useful cue for **headroom** could read “Very little spare capacity for extra traffic.”
- Ask “What was the team short of?” Accept spare capacity on the production system.
- Ask “What will determine the next rollout?” Accept Friday’s traffic report. The cue should leave that answer to the speaker.

## What to change after the pilot

- If explanations improve while the next point suffers, compare Essential against Balanced and remove redundant cues before adding detail.
- If people miss helpful cues, inspect when the phrase became stable and where people were looking. Measure audio-to-visible delay from a consented recording of the screen and audio. Distinguish transcription delay from extraction, selection and rendering.
- If correct cues still arrive too late, inspect long interim transcripts, the eight-second cutoff and the provider’s response time. Review missed opportunities as well as displayed cues.
- If listeners have to scroll to finish a cue, test shorter wording, more vertical space or a different display size at the same viewing distance. Keep detailed explanations available on request.
- Treat a convincing wrong explanation as a separate defect. Check the source, ASR revision and inference before adjusting cue frequency.

The timing, word counts and layout in this build are hypotheses. Keep a change only when it improves understanding without losing the following point or making listeners feel exposed.
