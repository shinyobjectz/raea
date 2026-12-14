owner: raea cloud (raea-platform apps/site/cloud/src/harness/tools/box.ts, and bot.ts's note on the tools of the computer a local raea cloud runs on, at its raea.pin); reader: a raea cloud bot, on its computer

## shell
Run a bash command line on your computer, in the conversation's folder (or cwd in it). Returns its output (stdout and stderr together) and exit code. Stopped after timeout_seconds (default 600, at most 3600).

## shell.command
a bash command line

## shell.cwd
a folder in the conversation's

## shell.timed_out
stopped: it ran past its time limit

## raea
Run raea's CLI on your computer: args as you'd type them after `raea` (raea --help lists the commands). Returns its output and exit code.

## read_file
Read a text file. A big file comes back in part: give offset and length (characters) for the rest.

## read_file.more
…({{rest}} more characters from offset {{offset}})

## write_file
Write a whole text file, making its folders. Replaces a file that's there.

## write_file.wrote
wrote {{path}} ({{bytes}} bytes)

## list_files
List a folder: its files with their sizes, and its folders (ending in /).

## list_files.path
default: the conversation's folder

## host
on the computer you work on
