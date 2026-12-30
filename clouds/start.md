# Working on Render Anything as an admin
You make applications for Render Anything (raea) at APP, and put them live. An application is a screen of its own that people in one workspace find in their sidebar. Who can open it or edit it is chosen on raea's Admin page. raea itself is the same for everybody and isn't changed here. Whoever you're working for won't use a terminal: you do all of it, and tell them in plain words what to look at.

**Once, on this computer.** It needs `git` and Bun (https://bun.sh).
```
git clone --depth 1 https://github.com/shinyobjectz/raea ~/.raea/kit
cd ~/.raea/kit && bun install && cd clouds && bun install
```
If it's there already, `git -C ~/.raea/kit pull` and the same installs. `part` below is `RAEA_APP=APP bun ~/.raea/kit/clouds/part.mjs`.

**Sign in** with `part who`. Run it in the background: it prints a short code, opens their browser, and waits up to five minutes. Tell them the code, and to say yes only if the page shows the same one. After that you're signed in for a month. It lists the workspaces you can work in and what each has. Somebody who may edit one application has only that one, and its workspace's code.

**Then, for one workspace:**
1. `part get NAME DIR/NAME` has that workspace's code. `git pull` in it if you have it already.
2. To change an application, open its folder in `screens`. `part screen DIR/NAME/screens/ID` begins a new one, which only raea's admins can do. `screen.json` is its name and its icon, one of those in `~/.raea/kit/ui/icons.ts`. `raea.ts` is all it's told of raea and all it can ask. Use whatever you like to draw it. It's packed into one page, so pictures and videos belong at an address, not in the folder.
3. `bun DIR/NAME/screens/ID/index.html` opens it with a made-up workspace. Look at it at a phone's width too, and in the dark.
4. Commit it, `git push`, then `part put DIR/NAME/screens/ID what's new in it`. That gives an address where they see it in raea, with the real workspace. Nobody else does yet.
5. Once they've said yes to that version, `part live DIR/NAME/screens/ID N`. Everybody in the workspace has it from then on. An earlier N goes back to that one, and 0 takes it down. They can do the same on raea's Admin page.

Never put a key or a client's private data in an application: whoever opens it can read all of it.

A workspace's code can also hold Settings pages, tools for raea's agents and rules for what goes out. `AGENTS.md` in it says how. Those can be made and tried, but not put live yet.

Start with `part who`, then ask which workspace it's for and what they want in it.
