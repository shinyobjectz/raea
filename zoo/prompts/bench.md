owner: the benches (sdk/raea/bench/bevy/eval/run.py, tools/bench/realtime/stage/page.tsx, tools/bench/notice); reader: the bench's model, or a driver over the stage page's actions

## bevy.craft
Read a craft file by name.

## bevy.no_craft
no craft file {{name}}; one of {{names}}

## realtime.call
a stage host call: {name, args}

## realtime.calls
several stage host calls sent at once: {calls: [{name, args}]}

## notice.usage
notice faults EDIT.tsx [--composition ID] [--frames N] [--seed N] [--json] | notice clip CLIP.json|FOLDER... [--real KEY]... [--fine KEY]... [--fine-from N] [--fine-upto N] [--real-from N] [--real-upto N] [--by NAME] [--seed N] [--json] | notice train [FOLDER]   (a composition's verdicts: raea check EDIT.tsx --only scene.faults|scene.motion --real KEY --fine KEY)
