# What a client has of its own. Everybody has the same app and shares one Convex project. What only one client
# has is a part: a component by its name in that project, with tables nobody else can see, which leaves with them if they go.
Feature: A client's own part

  @done
  Scenario: The matrix in a client's own database
    Given a database that's only that client's, with raea's matrix in it and tables of their own beside it
    When raea makes videos, and somebody comments on a row of them
    Then everybody who has it open sees it at once
    And who may comment and approve is the client's to say
    And their own tables can go by where a video stands, in the same transaction

  @needs(The matrix in a client's own database)
  Scenario: raea keeps up with a client's database
    When somebody there says something
    Then the raea that works for them hears it at once and answers, and nothing is done twice after either was away

  @needs(The matrix in a client's own database)
  Scenario: People sign in with WorkOS
    Given the client's own sign-in
    Then the same person is the same in their cloud and in ours

  @needs(The matrix in a client's own database)
  Scenario: The matrix as something to look at
    Given the library's matrix, in Solid and in React
    When it's put in an app with one command
    Then it shows a client's database, or anything else with factors

  @needs(The matrix as something to look at)
  Scenario: The library is there for anyone
    Given its own folder, with its own Apache licence and nothing in it that isn't ours to give
    Then the site shows each part working, and says the command that installs it

  @done
  Scenario: A client has something nobody else does
    Given a part with a page for Settings and a tool for agents
    Then that client's Settings has the page, drawn by raea, and its agents can use the tool
    And another client sees none of it, an agent can't change a setting, and no key opens somebody else's

  @done @needs(A client has something nobody else does)
  Scenario: Somebody new works on a client's part
    Given a folder made from nothing, or a workspace that's there and keeps what it has
    When they run dev
    Then raea itself is there on their computer with the part in it, and what they save is there at once
    And check says whether it can go live, and refuses code that reads another part's, and tables that don't fit the live data

  @needs(Somebody new works on a client's part)
  Scenario: A push puts it live
    When main is pushed
    Then it's checked on a copy of the live data, and is live for that client only once that passed

  @done @needs(A client has something nobody else does)
  Scenario: A client's own rule holds what's about to go out
    Given a part that says what has to be so before anything is posted, emailed or delivered
    When a step is about to send something that isn't
    Then nothing goes, and whoever looks reads why
    And it's a no too when the part can't be asked

  @done @needs(A client has something nobody else does)
  Scenario: raea supplies the services
    Given a tool that wants something from another app, a lookup or an email
    Then it says what raea is to ask, and raea asks with its own keys and that client's accounts
    And a part never has a key, can't take anything away, connect or post, and has a most it may ask in a day

  @needs(raea supplies the services)
  Scenario: A key that's the client's own
    Then somebody who runs the workspace gives it to raea in Settings, and a part can use it and never read it

  @needs(raea supplies the services)
  Scenario: A part has things made
    Then what each client's part has spent is counted, and it stops at what they agreed to

  @done
  Scenario: An application for one workspace
    Given somebody who looks after raea, whose agent has read /agents.md and signed in as them
    When the agent puts a version of a screen there
    Then only they can look at it, until they say it's live
    And then it's in the sidebar of everybody in that workspace, and in no other
    And it's walled off: it can't read raea, or any other workspace

  @done
  Scenario: Who an application is for
    Given an application, and its page in Admin
    Then it's for everybody who works in the workspace, or only for who's chosen
    And somebody asked in there by their email sees that application and nothing else
    And somebody who may edit it puts its versions live, by their own agent, and can do nothing to another

  @done
  Scenario: Somebody builds for a client
    Given a page in People that says `builds: yes`
    When they run `part get NAME` and say yes in their browser
    Then they have that client's code, and git has a new key for it each time it asks
    And once they're taken out, it has none

  @done
  Scenario: A client's own clients sign in
    Given somebody who may see what they're sent in some of the spaces
    Then they have every project they were sent there, and comment on it and approve it
    And every other way in is shut, and a test that signs in as one tries them all

  @needs(A client's own clients sign in)
  Scenario: Contractors work in the spaces they're in
    Given somebody who works in some of the spaces and no others
    Then nothing they write, ask an agent for or render can read another space

  @needs(Contractors work in the spaces they're in)
  Scenario: Another company's program
    Then it has a key for some spaces and some actions, which can be ended

  @needs(A push puts it live)
  Scenario: A client leaves
    Then their part runs as a database of their own, with everything in it
