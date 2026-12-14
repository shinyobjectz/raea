owner: raea cloud (raea-platform apps/site/cloud/src/harness/tools/connections.ts, at its raea.pin); reader: a raea cloud bot acting as the person's connected accounts

## connections
The accounts the person connected on raea.io (YouTube, Google Drive, Slack, LinkedIn, Facebook, Instagram, Threads, TikTok, X), each with its id and the API hosts connection_request reaches for it.

## connections.no_hosts
can't be called from here

## connections.broken
{{why}}: the person reconnects it on raea.io

## connection_request
Call a connected account's own API as that account (the YouTube Data API, Drive, Slack's Web API, LinkedIn's, Meta's Graph API, TikTok's, X's): an https URL on one of its hosts (see connections), the method, and a JSON body. raea makes the call with the account's token. Big uploads (a video) go from the computer: ask for an upload URL here, then PUT the bytes with curl there.

## connection_request.connection
a connection id from connections

## connection_request.not_reached
this agent's integration reaches {{providers}} only

## refused
raea-api answered {{status}}
