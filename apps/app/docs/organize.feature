Feature: How people organize their work in raea: the taxonomy under a workspace
  Set by Shane 11-04: the sidebar's Projects, Brief, Everything, Dailies and Checks confuse. "Project" means two things
  at once: the long-lived context (a client, a channel, a game you're on for a year) and the finite effort (this
  campaign, this trailer cut). Shane wants to live in feeds and boards, type into a composer and have the work
  "disseminate naturally", keep agents and libraries workspace-wide, and keep briefs as a file type, not a page.

  This file models the people who will use it and how they think about their data, so each candidate taxonomy can be
  walked through the same scenarios (docs/organize.md: four methods and their walk-through). The scenarios carry no
  task ids: they are a yardstick, not tasks. Whatever wins becomes app.feature tasks.

  What is fixed whatever wins:
    - A workspace holds members, plan, agents and libraries; a person can have several and switches at the top.
    - Items keep the fixed status list (planned, making, posted, seen, done) and versions (src/model/types.ts).
    - Agents are workspace members, called into any work; they are never owned by one project.
    - Stored work is plain Git with LFS pointers, media in R2 (memory platform-repo-layer): the taxonomy has to say
      what one repo is.
    - A native orchestrator agent reads what the person types and does the filing; the person never has to.

  Rule: The people

    Scenario: The solo builder on one long game
      Given a person making one game for a year or more, with agents for art, levels, sound and a trailer
      Then they think of "the game" as the whole world, and of art, levels, the trailer and the store page as parts
        of it that come and go
      And they never have a second client, and a top-level list with one row in it is noise to them

    Scenario: The agency producer with many clients
      Given a person running 25 clients: monthly retainers plus one-off jobs, most of them two-day ad batches
      Then they think "client, then this month's job, then its deliverables", with due dates and the client's approval
      And at any moment they want what is late and what is waiting on a client, across every client

    Scenario: The channel creator
      Given a person publishing a weekly long video and daily shorts, in a few running series
      Then they think in episodes, formats and the calendar; most work is the same shape every week
      And nothing ever "finishes": the channel goes on, only episodes ship

    Scenario: The small studio lead
      Given four people and their agents working on two games and some client work
      Then they think "who is on what" and "what is waiting for review", and hand work between people

    Scenario: The client reviewer
      Given someone outside the workspace who approves or notes the work made for them
      Then they see only their own work, in one place, and never the producer's other clients

    Scenario: The orchestrator agent
      Given raea's own agent, reading every sentence typed in a composer and every request from the API
      Then it has to place each request from a sentence and what it can see, and ask only when two places fit

    Scenario: The five-minute visitor
      Given any of the people above, opening raea at nine in the morning for five minutes
      Then they want what needs them, in order, and nothing else

  Rule: Starting work

    Scenario: A new client job from one sentence
      Given the producer types "new job from Acme: three TikTok ads for the spring drop, due Friday"
      Then it is set up without a form: the brief written, Acme's brand and references where agents read them, the
        three ads tracked with the due date
      And the producer sees it in the place they were already looking

    Scenario: A part of the long game starts
      Given the solo builder types "let's start on the trailer"
      Then the trailer is tracked on its own and ends when it ships, yet it is plainly part of the game: same assets,
        same agents, same references, no new top-level thing to visit

    Scenario: The weekly episode
      Given the creator's Monday
      Then the week's episode starts from the show's format without setting anything up again

    Scenario: A card on a board by hand
      Given a person on a board adds a card in a column with three words, "darker end card"
      Then it lands where that board is about and the orchestrator fills in the rest

  Rule: Asking in passing

    Scenario: A request typed somewhere general
      Given the producer types in the workspace's home "can Grade do a darker version of the Acme ad?"
      Then it reaches that ad's work without the producer saying where

    Scenario: A request that fits two places
      Given the solo builder has two games and types "make a trailer"
      Then the orchestrator asks exactly one question, which game, and files it

    Scenario: A request from outside
      Given a client's system posts a request through raea's API, or forwards an email
      Then it lands exactly where the same sentence typed by the producer would have

  Rule: Finding and tracking

    Scenario: The morning check
      Given the five-minute visitor
      Then one place lists what is waiting on them across the whole workspace, oldest ask first

    Scenario: Something from three months ago
      Given the producer wants "the blue Acme ad Grade made in the spring"
      Then they find it in a couple of steps without remembering which board or feed it was in

    Scenario: Status across clients
      Given the producer on Thursday
      Then they see what is late and what is waiting on a client, across every client, in one place

    Scenario: Who is on what
      Given the studio lead
      Then they see each person's and each agent's current work, and what waits for review

    Scenario: Several boards on one long effort
      Given the solo builder wants an art board by asset and a release board by milestone, both over the game
      Then a card that belongs to both shows on both, and is still one card

  Rule: Agents and context

    Scenario: One agent for several clients
      Given Grade works for three clients
      Then each client's taste, brand and notes go with Grade's work for that client, and nothing leaks between them

    Scenario: The agent finds its context
      Given an agent picks up any piece of work
      Then it finds the brief, brand and references for that work without the person attaching them

  Rule: Ending and growing

    Scenario: A finished job
      Given the spring drop is delivered
      Then it leaves the producer's way, stays findable, and its repo is backed up (Settings, Back up)

    Scenario: Work that never ends
      Given the creator's channel and the builder's game
      Then nothing nags them to close it, and it does not grow an unbounded list of finished things in their way

    Scenario: A year of growth
      Given the producer after a year: 30 clients, about ten jobs a month
      Then the sidebar is still about as short as on day one

    Scenario: Splitting something that got big
      Given the game's art has become its own conversation with its own agents
      Then it gets its own place later, without the person moving cards or files by hand

    Scenario: The client reviewer's view
      Given the producer shares Acme's work with Acme
      Then Acme sees Acme's work, approves and leaves notes, and sees nothing else

  Rule: How a method is weighed
    Scenario: Each scenario, each method
      Then each method is walked through every scenario above as fits, strains (works with a workaround or an extra
        decision) or breaks (the person has to bend how they think), with a line saying why
      And beyond the count: how many decisions a person makes before typing, how long the sidebar gets, whether there
        is exactly one way to start work, and what one repo is
