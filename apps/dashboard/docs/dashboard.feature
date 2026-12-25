@spec
Feature: The dashboard both apps draw keeps work in view, counts one way and names things one way
  Shane, 2026-11-28: an audit of the desktop and cloud app (the /oux skill; report
  https://claude.ai/artifact/Umpwf6HdjD6ZxLBUc1XBNy) found a project could leave every list, "Needs you" was three
  different numbers, and one status had four words. No feature file described the dashboard (board-simple: Inbox,
  Projects, Agents, Workflows, Libraries, Share, Settings), so nothing said these must hold. This file says it.
  Each scenario's proof is a test in apps/site/cloud/test/dashboard.test.ts, named by its id.

  Background:
    Given the dashboard raea cloud and the raea app both draw (apps/site/cloud/board-simple)
    And a project's status is one of: queued, working, needs_you, needs_info, failed, stopped, done, delivered

  Rule: Nothing a person stops can disappear

    @done
    Scenario: DB1. A stopped project stays on the board
      Given a project that is working
      When I stop it
      Then it is on the board in the folded Stopped group at the foot of To do
      And its menu offers "Start it again"
      And every status the API can set has a place on the board

  Rule: Needs you is one number
    Amended by home.feature (12-03): a stop waits on one party, so "what needs me" is the homepage's Waiting on you band,
    and the board's column, renamed Waiting, is every project waiting on anyone.

    @done
    Scenario: DB2. The badge, the band and the column agree
      Given three projects waiting for a decision, one that failed and one that stopped at a limit
      Then the rail's Inbox number is the server's count of what waits on me (the Waiting on you band)
      And each project in that band is in the Projects board's Waiting column, which holds every waiting project
      And in a workspace of one person (the raea app's own cloud) the band and the column are the same projects
      And a project I stopped myself is in none of the three
      And what the Inbox counts beyond those projects is not a project's state: a new comment, or an alert that has
        no project (a sync that failed)

  Rule: A status has one word

    @done
    Scenario: DB3. A project's status reads the same on every page
      Given a project that failed
      Then the Inbox, the board, its workflow's page, its agent's page and its own page name its state "Failed"
      And no page of the dashboard keeps a status map of its own

  Rule: An approval is asked for

    @done
    Scenario: DB4. Dragging a card to Done can be undone
      Amended by home.feature HM5a (12-03): the same 6 s Undo as Approve on an Inbox card, in place of a question.
      Given a project waiting for my decision
      When I drag its card to Done
      Then I am told it's approving and the agent carries on, with Undo
      And nothing is sent for 6 s, and Undo puts the card back
      And a client approving a delivery on a review link is asked the same way

  Rule: The words on screen are the rail's

    @done
    Scenario: DB5. Inbox, never feed; two verbs take a card away
      Then no menu, toast or label of the dashboard says "feed"
      And a card leaves the Inbox by "Got it" or "Remove" only
      And the rail's Agents, Share and Plugins open #/agents, #/share and #/plugins, with the old addresses kept

    @done
    Scenario: DB6. An address that names no page says so
      When I open an address the dashboard has no page for
      Then I am told there is no page there, and shown the Inbox at its own address

  Rule: What a person has finished with can be cleared, and nothing is lost by it (12-10)

    Scenario: DB7. A card, or Done or Waiting whole, is cleared from the board
      When I right-click a card that isn't working and choose "Clear from the board"
      Or I right-click the Done or the Waiting column and choose "Clear Done (N)" or "Clear Waiting (N)"
      Then those cards leave the board at once, on every device, with Undo
      And each project is kept as it was: search finds it, and its menu puts it back on the board
      And a cleared card comes back by itself when its status moves (a cleared stop that needs me again is shown)

    Scenario: DB8. The whole inbox is cleared to a clean slate
      When I right-click the Inbox's page and choose "Clear the whole inbox (N)"
      Then every card leaves it, what waits on me too, with Undo; "Show removed" shows them again
      And each comes back when something new happens on it; the board keeps every project as it is

  Rule: A space opens on its projects, and a test opens as its matrix (12-25)
    Shane: a list that says what a project is about or contains without overdoing it, with workspaces and spaces kept;
    of the project layouts, only the testing matrix for now. Proof: test/space-projects.test.ts.

    Scenario: DB9. A space is the list of its projects
      When I open a space
      Then I see its projects, what waits on people first, or by date or name when I sort them so
      And each says what's in it (a test: "48 cuts from 6 hooks, 4 bodies and 2 endings") and where it stands
      And the top row starts a new project, and Chat is one click away
      And search reads inside every project of the space and opens the cut it found

    Scenario: DB10. Cuts that cross two things open as a testing matrix
      Given a project whose cuts are named by hook, body, ending, angle or the campaign workflow's own names
      When I open it and it isn't at work
      Then its cuts are a grid of those things, one square a cut, its versions and sizes inside it
      And I pick a square, a column, a row or everything, then approve or comment on what I picked
      And nothing is sent until I send it on the review, which carries every comment and what I approved
