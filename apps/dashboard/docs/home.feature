@spec
Feature: The homepage says what waits on me, what is running and what is new, and every stop waits on someone
  Shane, 2026-12-03, after the feeds and inboxes research (seen against the Inbox in board-simple/inbox.js): a stop
  "should be assigned to you. projects would be everyone", and starting a project from a form names who signs it off and
  which people receive updates by email. His answers the same day:
    - an agent assigned a stop may sign it off, except Spend, which is always a person's;
    - a stop no one was named for waits on whoever started the project;
    - a teammate may answer a stop that waits on someone else, recorded as themselves, and the one it waited on is told;
    - an outside agent joins through the workspace's MCP server, signed in as a member.
  The Inbox mixed five things in one stream (stops, deliveries, answered rounds, what's running, alerts) under a
  Needs you / Everything switch. Here the homepage keeps them apart. This file amends dashboard.feature DB2: the badge is
  what waits on me; the board's Waiting column is what waits on anyone, each card with its face.
  Proofs are tests in apps/site/cloud/test/home.test.ts (API) and test/home-personas.mjs (WebKit), named by id.

  Background:
    Given the dashboard raea cloud and the raea app both draw (apps/site/cloud/board-simple)
    And a party is a person (an email), a workspace agent, an outside agent signed in over MCP, or a person in Slack,
      Asana or Linear: projects.ts Assignee {via: email | slack | asana | linear | agent | mcp, id, name}

  Rule: The spec is checked against people, not one account

    Scenario: HM0. Seven workspaces stand for every user
      Given stand-in workspaces for a new person with no projects, one person with one project, an agency with forty
        projects for six clients, a team of three with stops waiting on each other, a workspace whose runs keep failing,
        one with five hundred things in its history, and one with a workspace agent assigned a stop
      Then each scenario below is run on each of them where it applies

  Rule: Every stop waits on one party

    @done
    Scenario: HM1a. A project always knows who signs it off
      When a project starts
      Then its assignee is who what arrived names, else its workflow's assignee, else whoever started it (me in the
        studio, the email a form was filled in with)
      And a project started by a webhook, a schedule or the API with no one named is its workspace owners' and admins'
      And a project made before this reads the same way, with nothing written to it

    @done
    Scenario: HM1b. A stop says who it waits on
      Given a workflow whose Rough cut step is signed off by "agent:ag-reviewer" and whose other steps by the assignee
      When its project stops at Rough cut
      Then the stop waits on that agent (waiting.on), and the plan keeps it on the stop's report (ON)
      And at its other stops it waits on the project's assignee
      And a stop signed off by anyone with the link waits on the assignee, who chases it

    @done
    Scenario: HM1c. People are kept in the loop
      Given a saved workflow with two people and a legacy agent in its loop
      When it starts a project
      Then its loop contains the two people and any email recipients added on the form, each once
      And the loop never holds a stop

  Rule: Who answered is who answered

    @done
    Scenario: HM2a. A teammate's answer is theirs
      Given a stop that waits on ana@studio.com
      When ben@studio.com approves it in the studio
      Then the report's approvers say ben@studio.com, not "your team"
      And Ana is told Ben decided it, with its link

    @done
    Scenario: HM2b. An agent signs off what it was given, never money
      Given a stop that waits on a workspace agent
      Then that agent reviews it on its own Sprite (boxes.ts boxForAgent), never on another agent's
      And it approves, or sends it back with a note, through the same decision a person makes, recorded as agent:<id>
      And a workflow that gives the Spend step to an agent or an MCP agent is refused when saved
      And an agent's answer at a Spend stop is refused: "Spend is signed off by a person"

  Rule: Starting a project names its people

    @done
    Scenario: HM3. The form says who signs off and who is in the loop
      When I start a project from a workflow's form
      Then one quiet row says "Signs off: You" (or the workflow's assignee) and "In the loop: +"
      And In the loop offers people with searchable names and email addresses and accepts a typed email
      And workspace and connected agents appear only for sign-off
      And the workflow's own page and each step's "Who signs it off" use the same picker
      And the project's page shows its assignee and loop and changes them the same way

  Rule: The homepage is three bands and each project is in one

    @done
    Scenario: HM4a. What waits on me, what is running, what is new
      When I open the homepage
      Then "Needs your input" lists my decisions and failures, newest first
      And each update leads with what happened and when, with its project and only its own previews
      And new comments wait on no one: they fold into their project's card
      And "Working now" is one live line per project or session at work
      And "Ready to review" holds the previews that only need a look
      And "Recent activity" shows the latest event per other project in the last 30 days, newest first
      And no project is in two bands, or twice in one
      And there is no Needs you / Everything switch: the filter picks a client only

    @done
    Scenario: HM4b. A project's history folds into its card
      Given a project answered at four rounds, with two comments since
      Then its card shows the latest and "3 earlier rounds · 2 comments", opened in place

    @done
    Scenario: HM4c. A long history pages
      Given a workspace with five hundred things in its history
      Then the homepage shows thirty at a time with "Load more", and ends with "That's the last 30 days"
      And what arrives while I page is neither skipped nor shown twice

    @done
    Scenario: HM4d. The board is everyone's
      Then the Projects board's Waiting column holds every project waiting on anyone, each card with the face of who
        it waits on

  Rule: A card offers one thing to do

    @done
    Scenario: HM5a. Each kind of card has one primary action
      Then each decision opens its review, a failure offers Try again, and a delivery offers Open delivery
      And Open review on a preview leaves it pending until I choose Got it
      And no card shows more than two others; the rest are under More
      And a stop with nothing left to answer and its files on the card also offers Approve, sent only after 6 s with Undo
      And a card dragged to Done on the board is approved the same way, after 6 s with Undo (dashboard.feature DB4)

    @done
    Scenario: HM5b. An agent can ask me to choose
      Given an agent shows three hooks with intent choose, one marked as its pick
      Then the card shows the three, its pick marked and none chosen
      And my choice goes back to it as the stop's answer, after 6 s with Undo

  Rule: Seen is mine, everywhere

    @done
    Scenario: HM6. The badge counts what waits on me
      Then the rail counts my pending decisions and previews, 99+ past 99
      And what I have seen is kept on the server, so the app and the browser agree
      And a stop or failure waiting on me is badged and told; a delivery or failure is told to the loop; comments and
        work in progress are never told

  Rule: The page holds still and can be read without a mouse

    @done
    Scenario: HM7. New things wait for me, keys are shown, an empty inbox is clear
      Given I have scrolled down
      When something new arrives
      Then a "1 new" pill shows and nothing moves under me
      And each band is a feed of articles (role feed, article, aria-posinset, aria-setsize, aria-busy)
      And ? lists J, K, Enter, A and E
      And an empty inbox says it is clear and shows the setup steps left, with no composer (12-10: a project starts
        from the board or a workflow)

  Rule: Outside agents work the same way in

    Scenario: HM8. An agent signed in over MCP sees what waits on it and answers
      Given Claude Code connected to the workspace's MCP server, signed in as shane@studio.com
      Then it is "Claude Code (shane@studio.com)", a party a stop can name
      And its tools list what waits on it, decide, list workflows, start a project from a workflow's form with an
        assignee and a loop, show work, comment, and read a project
      And each calls the same route the dashboard does
      And what it shows waits on its person; a stop assigned to it, it answers, recorded as itself; Spend never

    @done
    Scenario: HM9. raea show can ask for a choice
      When a session runs `raea show --choose` with three files, one marked as its pick
      Then the raea app's host sends intent choose with the options, and the answer comes back as the choice
      And the pick is kept on the stop's answer, and the session hears it by the option's name
      And raea's skill says how to connect a coding agent to the workspace's MCP server
