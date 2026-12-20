#!/bin/zsh
# The "before" scene: four Terminal windows, four real Claude Code sessions, all answering at once.
# First run only:  demo/terminals.sh --trust   opens each folder so its trust question can be answered off camera.
ROOT=/Users/Shared/quiet-lectern-demo
names=(travel-planner recipe-app budget-tracker garden-log)
prompts=(
  "Read notes.md and suggest a calm three-day plan for Kyoto. Explain your reasoning and compare the days in a table."
  "Read search.js and recipes.json. Explain how the search works and what you would improve first, and why."
  "Read expenses.csv. What stands out, and what would you look at next month? Include a table by category."
  "Read log.md. What is going wrong with the tomato and the lettuce, and what should I do next week?"
)
bounds=("0, 30, 860, 520" "860, 30, 1720, 520" "0, 520, 860, 1010" "860, 520, 1720, 1010")
for i in 1 2 3 4; do
  cmd="cd $ROOT/${names[$i]} && export PS1='> ' && clear && claude"
  [[ "$1" == "--trust" ]] || cmd="$cmd '${prompts[$i]}'"
  osascript - "$cmd" <<OSA
on run argv
  tell application "Terminal"
    activate
    do script (item 1 of argv)
    set bounds of front window to {${bounds[$i]}}
  end tell
end run
OSA
done
