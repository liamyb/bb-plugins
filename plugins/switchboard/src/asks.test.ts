// Run with `npm test` (Node's own test runner; Node 23.6+ strips the types).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answerButtons,
  finalMessage,
  proseParagraphs,
  readAsk,
  readTurnAsk,
  replyAsk,
  sentences,
  turnMessages,
} from "./asks.ts";

const ui = (body: string) => "```ui\n" + body + "\n```";

test("buttons with no action are answers; buttons that do something aren't", () => {
  assert.deepEqual(answerButtons('Card("x", [Button("Mark it complete"), Button("Leave it open")])'), [
    "Mark it complete",
    "Leave it open",
  ]);
  assert.deepEqual(answerButtons('Button("Send", variant: "primary"), Button("Hold")'), ["Send", "Hold"]);
  assert.deepEqual(answerButtons('Button("Open", OpenUrl("https://x")), Button("Copy", Copy("y"))'), []);
  assert.deepEqual(answerButtons('Button("Go", [Set($a, 1), Send("go")], variant: "primary")'), []);
});

test("a draft waiting for your send is a go-ahead", () => {
  const vendors =
    "Point 2 commits you to a new limit. If you send this, I'll draft that line to Robin next.\n\n" +
    ui('Card("Reply to Kim", [Button("Send", variant: "primary"), Button("Hold")])');
  assert.equal(replyAsk(vendors), "go-ahead");
  assert.equal(replyAsk('Here\'s the draft.\n\n> Hi Pat, could you check this?\n\nSay "send" and it goes.'), "go-ahead");
  assert.equal(replyAsk('It\'s tested and live. When you\'re happy, say "Push it as 0.2.7".'), "go-ahead");
  // A real reply that was missed until "say" took any word.
  assert.equal(
    replyAsk('I took your "send" as covering the message only. If you\'re happy with the revised draft in my last reply, say "OK" and I\'ll write it in.'),
    "go-ahead",
  );
});

test("a question, a form, a plan or a decision is a question", () => {
  assert.equal(replyAsk("It's moved to your Pip List. Shall I mark it complete?\n\n" + ui('Card("x", [Button("Mark it complete"), Button("Leave it open")])')), "question");
  assert.equal(replyAsk("Two things to settle first.\n\n" + ui('$a = ""\nCard("x", [Form([Choice($a, ["A", "B"], label: "Which?")])])')), "question");
  assert.equal(replyAsk("Here's the plan.\n\n" + ui('Card("x", [Plan([{title: "Do it"}])])')), "question");
  assert.equal(replyAsk("I've looked at both.\n\nWhich one should I build?"), "question");
  assert.equal(replyAsk("Still waiting on you from my last reply: the supplier draft.\n\nOn the new ask, it's done."), "question");
  // A closing list of what's owed.
  assert.equal(replyAsk("Everything is logged.\n\nThree things are still with you:\n- **A:** route it.\n- **B:** share the list."), "question");
  assert.equal(replyAsk("Both options cost the same. It's your call."), "question");
});

test("an update with nothing asked is an update", () => {
  assert.equal(replyAsk("I've sent the reply in your DM. If Kim asks for a PDF, I'll build it."), null);
  assert.equal(
    replyAsk("I won't send the note.\n\n" + ui('Card("Next", [FollowUps(["List everything open", "Draft the columns"])])')),
    null,
  );
  // Mentions of send that don't ask for one: a relay about another thread, and a report.
  assert.equal(replyAsk('It\'ll draft the note for your "send".\n\n' + ui('Threads(["thr_abc"])')), null);
  assert.equal(replyAsk("That thread is also waiting on you for the notes draft, so it's there when you're ready."), null);
  assert.equal(replyAsk('Sent on your "send" at 14:02, and the hub record has it.'), null);
  assert.equal(replyAsk('You said "send" at 14:02, so it went to Robin and Pat.'), null);
  // What something else says isn't for you to say.
  assert.equal(replyAsk('The meeting notes say "Finance Team" sends it.\n\nThe model is fixed.'), null);
  assert.equal(replyAsk('The watch list will say "Behind" every morning until the first read lands.\n\nIt\'s live.'), null);
  assert.equal(replyAsk('Nothing goes until you say "send".\n\nThe draft is in the file.'), "go-ahead");
  assert.equal(replyAsk('You can send it yourself, or say "send" and I\'ll post it.\n\nThe doc is updated.'), "go-ahead");
  assert.equal(replyAsk('Two ways on:\n- **Go:** say "send" once you\'re happy.\n\nThe rest is logged.'), "go-ahead");
  assert.equal(replyAsk(null), null);
  assert.equal(replyAsk(""), null);
});

test("questions in a draft, in quotes, in code or in a link don't count", () => {
  assert.equal(replyAsk("Here's the reply.\n\n> Hi Robin, could you confirm the list size?\n\nIt's in the drafts file."), null);
  assert.equal(replyAsk('Your words: "How can we solve for that?" I\'ve routed it to the Switchboard thread.'), null);
  assert.equal(replyAsk("The endpoint is `events?types=x` and the page is https://example.com/a?b=c now."), null);
  // A question earlier on, then a closing statement: it's been answered in the reply itself.
  assert.equal(replyAsk("Why did it fail?\n\nBecause the token expired. I've renewed it."), null);
});

test("4 Dec: an ask in the middle of a reply counts, whatever comes after it", () => {
  // A draft waiting for your send, with the buttons last.
  assert.equal(
    replyAsk(
      "Nothing is ready to upload yet.\n\n## Draft reply to Kim\n\n> Hi Kim, could you hold off until next week?\n\n" +
        ui('Card("Reply to Kim", [Button("Send", variant: "primary"), Button("Raise it on the call instead"), Button("Hold")])'),
    ),
    "go-ahead",
  );
  // Something for you to do, two status paragraphs before the end, with no question mark.
  const login =
    "The read failed because the login on your Mac has expired.\n\n" +
    "**To get yesterday back:** run this in Terminal, sign in as you@example.com, then tell me and I'll rerun the read and republish:\n\n" +
    "```\ngcloud auth login\n```\n\n" +
    "**Rest of the morning run:** fine. Every other read came through.\n\n" +
    "**Separate small issue:** one check disagrees by a few cents. I haven't looked into it yet.";
  assert.equal(replyAsk(login), "action");
  // Each of its signals on its own.
  assert.equal(replyAsk("Please run this in a terminal:\n\n```\nopen ~/Downloads\n```\n\nThe rest is done."), "action");
  assert.equal(replyAsk("I don't enter passwords, so please sign in and tell me when you're in.\n\nEverything else is logged."), "action");
  assert.equal(replyAsk("Tell me once it's gone, and I'll move the checks.\n\nThe rest is logged."), "action");
  assert.equal(replyAsk("The page keeps logging you out, so I need you to log in again.\n\nThe rest is logged."), "action");
  assert.equal(replyAsk('Say "send" and it goes.\n\nThe other two drafts are unchanged.'), "go-ahead");
  assert.equal(replyAsk("Shall I move it, and to what date?\n\nEverything else is on the board."), "question");
  assert.equal(replyAsk("Tell me which it is and I'll either send the draft or re-test it.\n\nThe tests pass."), "question");
});

test("what only might need you, the agent's own steps and reports of what's done aren't asks", () => {
  assert.equal(replyAsk("It's pushed. If a link still opens a pane, reload that window with Cmd+R.\n\nThe task is closed."), null);
  assert.equal(replyAsk("To undo it, run `reset`. It's live now."), null);
  assert.equal(replyAsk("Let me know if you'd like the PDF as well.\n\nThe page is up."), null);
  assert.equal(replyAsk("Click the card to open it. Reload the tab to see it.\n\nIt's live."), null);
  assert.equal(replyAsk("I ran the tests and they pass. I've sent the note.\n\nNothing else needs you."), null);
  assert.equal(
    replyAsk("Once the noon check has saved a copy, I'll:\n1. Re-run the actuals step.\n2. Publish the data.\n\nNothing needs you."),
    null,
  );
  assert.equal(replyAsk("Still open:\n- **My side:** confirm the rebuild has caught up, then run one verifier.\n\nThat's all."), null);
  assert.equal(replyAsk("They agreed to:\n- send the link with UTMs;\n- confirm the QR code won't change.\n\nNothing needs you."), null);
  // Questions earlier in the reply that aren't put to you.
  assert.equal(replyAsk("Why did it break? The token expired.\n\nWhat's left? Nothing.\n\nIt's renewed."), null);
});

test("an ask's key is its words, so the same ask repeated in a later reply has the same key", () => {
  const first = readAsk("I've logged it.\n\nStill waiting on you: whether to raise it with Sam once your access is in.");
  const again = readAsk("The board is tidy now.\n\nStill waiting on you:  whether to raise it with **Sam** once your access is in.");
  const other = readAsk("The board is tidy now.\n\nStill waiting on you: the supplier draft.");
  assert.equal(first?.kind, "question");
  assert.equal(first?.key, again?.key);
  assert.notEqual(first?.key, other?.key);
  // Same words, different kind of ask: a different key.
  assert.notEqual(readAsk('Say "send".')?.key, readAsk("Send.\n\n" + ui('Card("x", [Button("Send")])'))?.key);
  // The front desk's own line doesn't: its items are in Today's asks.
  assert.equal(replyAsk("Still waiting on you here: the draft to Kim; the plan pick.\n\nOn the new ask, it's routed."), null);
  // A line saying something's still owed is a repeat; a fresh ask isn't.
  assert.equal(first?.repeat, true);
  assert.equal(readAsk("Shall I send it?")?.repeat, false);
  assert.equal(readAsk("Still waiting on you from my last reply: the draft.\n\nNew ask done.")?.repeat, true);
});

test("saying nothing's waiting, or naming the group, isn't handing you something", () => {
  assert.equal(replyAsk("I checked the board. Nothing there is waiting on you."), null);
  assert.equal(replyAsk("The draft went at 14:02. That one is no longer waiting on you."), null);
  assert.equal(replyAsk("Opening it from Updates now moves it to Still with you."), null);
  assert.equal(replyAsk("It's logged.\n\nOne thing is still with you: the plan pick."), "question");
  assert.equal(replyAsk("It's logged.\n\n- The heads-up to Sam is still with you."), "question");
  assert.equal(replyAsk("Both cost the same. It's your call."), "question");
});

test("a /compact after a reply doesn't hide the reply, and an early waiting line counts", () => {
  const ask = { seq: 8, type: "item/completed", data: { item: { type: "agentMessage", text: 'Say "send" and it goes.' } } };
  const compacted = [
    { seq: 12, type: "turn/completed", data: {} },
    { seq: 11, type: "item/completed", data: { item: { type: "contextCompaction" } } },
    { seq: 9, type: "turn/completed", data: {} },
    ask,
    { seq: 7, type: "item/completed", data: { item: { type: "commandExecution" } } },
    { seq: 6, type: "turn/completed", data: {} },
  ];
  assert.deepEqual(turnMessages(compacted), ['Say "send" and it goes.']);
  assert.equal(readTurnAsk(turnMessages(compacted))?.kind, "go-ahead");
  // A real turn with tool calls and no message isn't passed over.
  const silent = [
    { seq: 12, type: "turn/completed", data: {} },
    { seq: 11, type: "item/completed", data: { item: { type: "commandExecution" } } },
    { seq: 9, type: "turn/completed", data: {} },
    ask,
  ];
  assert.equal(turnMessages(silent), null);
  // "Still waiting on you…" in the turn's first message, an update last.
  const turn = [
    "Still waiting on you from my last reply: the supplier draft.\n\nOn the new ask, I'll check the logs.",
    "The logs are clean and the job reran at 10:02.",
  ];
  assert.equal(readTurnAsk(turn)?.kind, "question");
  assert.equal(readTurnAsk(turn)?.repeat, true);
  assert.equal(readTurnAsk(["Checking.", "All done, nothing needs you."]), null);
  // Quoted in a draft earlier on: not counted.
  assert.equal(readTurnAsk(["> Still waiting on you from my last reply: x", "Done."]), null);
});



test("sentences drop list markers and bold labels, and say which were in a list", () => {
  assert.deepEqual(sentences(["**To fix it:** run this. Then wait.", "- **Mine:** do that\n2. Next one"]), [
    { text: "Run this.", listed: false },
    { text: "Then wait.", listed: false },
    { text: "Do that", listed: true },
    { text: "Next one", listed: true },
  ]);
});

test("prose comes back without code, drafts or links", () => {
  assert.deepEqual(proseParagraphs("One.\n\n```ui\nCard()\n```\n\n> draft\n\nTwo [link](https://x) `code`."), [
    "One.",
    "Two link `…`.",
  ]);
});

test("the reply is the last agent message of the newest finished turn", () => {
  const rows = [
    { seq: 10, type: "turn/completed", data: {} },
    { seq: 9, type: "item/completed", data: { item: { type: "reasoning" } } },
    { seq: 8, type: "item/completed", data: { item: { type: "agentMessage", text: "Final." } } },
    { seq: 7, type: "item/completed", data: { item: { type: "agentMessage", text: "Working on it." } } },
    { seq: 6, type: "turn/completed", data: {} },
  ];
  assert.equal(finalMessage(rows), "Final.");
  // Out of order, still newest first by seq.
  assert.equal(finalMessage([...rows].reverse()), "Final.");
  // A turn still running: nothing to judge yet.
  assert.equal(finalMessage([{ seq: 11, type: "item/completed", data: { item: { type: "agentMessage", text: "x" } } }, ...rows]), null);
  // The finished turn's message is past what was read.
  assert.equal(finalMessage([{ seq: 10, type: "turn/completed" }, { seq: 9, type: "turn/completed" }]), null);
  assert.equal(finalMessage(null), null);
});

test("8 Dec: two drafts that each ask you to say \"send\" don't share a key", () => {
  const first = readAsk('Here\'s the draft.\n\nOnce you say "send", I\'ll go in this order:\n1. Post the message.');
  const second = readAsk('Here\'s the reply.\n\nBefore you say "send", check two things:\n- **What you\'re committing to:** two dates.');
  assert.equal(first?.kind, "go-ahead");
  assert.equal(second?.kind, "go-ahead");
  assert.notEqual(first?.key, second?.key);
  // The same paragraph word for word on its next turn: the same ask.
  const again = readAsk('Here\'s the new version.\n\nBefore you say "send", check two things:\n- **What you\'re committing to:** two dates.');
  assert.equal(again?.key, second?.key);
});
