# docs

Documentation that spans more than one folder.

- [system/](system/): how raea's pieces fit ([map.md](system/map.md)), the register of what is broken
  ([broken.tsv](system/broken.tsv)), who owns each fact, the glossary and the census.
- [manual/](manual/): the manual raea.io/docs serves; its `reference/` pages are generated (tools/manual-ref.sh).
- [skills/](skills/): how the agent skills in `skills/` are written and checked.
- [decisions/](decisions/): decisions with the reasons behind them.
- [settings.md](settings.md): the settings a person sets (the agent's model provider, the optional API for generated
  music and speech, checks), and where they go.
- The `.feature` files here are the behaviour specs of code that spans folders. A spec of one part sits beside its
  code, for example [`sdk/shell/shell.feature`](../sdk/shell/shell.feature) and an integration's `specs/` folder.

Each folder's own README describes that part of the code.
