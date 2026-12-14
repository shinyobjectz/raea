owner: raea cloud (raea-platform apps/site/api/src/connect/apple.ts, apps/site/api/src/connect/atproto.ts, apps/site/api/src/connect/bluesky.ts and more, at its raea.pin); reader: an agent calling raea-api (raea.io's API: the raea app, its CLI and their agents call it): what a call it made refuses or fails with

## apple.id_tokens_nonce_match
the ID token's nonce doesn't match this sign-in

## apple.id_tokens_issuer
the ID token's issuer is {{iss}}

## apple.id_token_raea
the ID token isn't for raea

## apple.no_apple_services_id
no APPLE_SERVICES_ID, APPLE_TEAM_ID, APPLE_KEY_ID or APPLE_PRIVATE_KEY on the Worker

## atproto.authorization_server_says
the authorization server says it's {{issuer}}, not {{as}}

## atproto.pds_names_no_authorization
the PDS names no authorization server

## atproto.has_no_pds
{{did}} has no PDS

## atproto.bluesky_handle_like_name
a Bluesky handle, like name.bsky.social

## atproto.no_bsky_client_key
no BSKY_CLIENT_KEY on the Worker

## bluesky.token
the token is for {{sub}}, not {{did}}

## bluesky.answer_came
the answer came from {{get}}, not {{issuer}}

## bluesky.your_bluesky_handle_like
your Bluesky handle, like name.bsky.social

## crypt.token_key_must_bytes
TOKEN_KEY must be 32 bytes, base64

## crypt.no_token_key_worker
no TOKEN_KEY on the Worker

## google.google_sent_no_id
Google sent no ID token for Drive

## google.google_account_has_no
that Google account has no YouTube channel; make one on YouTube, then connect again

## google.youtube_channels
youtube channels: {{status}}

## google.no_google_client_id
no GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET on the Worker

## oauth.no_code_came_back
no code came back

## oauth.sign_was_cancelled
{{title}} sign-in was cancelled ({{get}})

## oauth.sign_was_started_another
this sign-in was started in another browser; start it again here

## oauth.login_has_nothing_raea
that {{title}} login has nothing raea can publish to

## oauth.accounts_email_verified
that {{title}} account's email isn't verified

## oauth.sent_no_id_token
{{title}} sent no ID token

## oauth.connection_needs_reconnecting
this {{title}} connection needs reconnecting: {{broken}}

## oauth.sign_didnt_start_here
this sign-in didn't start here, or took too long; try again

## pick.drive_connection_was_removed
that Drive connection was removed

## pick.pick_was_opened_another_2
this pick was opened in another browser; start it again from raea

## pick.pick_was_opened_another
this pick was opened in another browser

## pick.drives_picker_set_up
Drive's picker isn't set up on this server

## pick.pick_open_any_more
this pick isn't open any more; start it again from raea

## providers.raea_connect_connects
raea doesn't connect to {{id}}; it connects to {{providers}}

## providers.error
{{what}}: {{status}} {{text}}

## providers.no_client_id_client
no {{name}}_CLIENT_ID or {{name}}_CLIENT_SECRET on the Worker

## providers.unavailable
{{title}}_unavailable

## routes.has_nothing_read_before
{{title}} has nothing to read before posting

## routes.posts_dont_go_channel
{{title}} posts don't go to a channel

## routes.raea_keeps_connections_tokens
raea keeps this connection's tokens to itself

## routes.way_sign_connection
{{title}} is a way to sign in, not a connection

## routes.drive
drive: {{status}}

## routes.drive_has_no_such
Drive has no such file that raea may read: pick it in the Drive picker first

## routes.youtube_upload
youtube upload: {{status}} {{text}}

## routes.private_unlisted_public
private, unlisted or public

## routes.videos_size_bytes
the video's size in bytes

## routes.connection
that connection is {{provider}}, not {{kind}}
