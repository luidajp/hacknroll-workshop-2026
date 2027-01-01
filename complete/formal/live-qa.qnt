// Live Q&A: one question, one or two phones, and a network that loses, repeats and delays requests.
// Read README.md first. Each action names the code it describes.
module liveQa {
  // Design choices. The modules at the end of the file switch them one at a time.
  const COUNT_ONCE: bool             // a repeated vote changes nothing
  const ONE_AT_A_TIME: bool          // a phone sends its next vote request after the previous one ends
  const SNAPSHOT_ON_CONNECT: bool    // a new stream starts with the current list
  const ROLL_BACK_TO_CONFIRMED: bool // save, and go back to, only votes the server accepted

  // Size of the search. Real phones have no tap limit.
  const PHONES: Set[str]
  const MAX_TAPS: int     // per phone
  const MAX_ATTEMPTS: int // 3 in send()

  // ---------- State ----------

  // One press of the vote button, and the request it causes.
  // Waiting: in the queue, or pausing before a retry. Sent: no reply yet.
  // Accepted (204) and Rejected (409): the reply is on its way back.
  // Kept and RolledBack: finished. Forgotten: the page was reloaded first.
  type Status = Waiting | Sent | Accepted | Rejected | Kept | RolledBack | Forgotten
  type Tap = { add: bool, attempt: int, status: Status }

  // A copy of a request somewhere in the network. Each attempt is its own copy.
  type Message = { phone: str, tap: int, attempt: int, add: bool }

  type Board = { votes: int, answered: bool }

  // The ways a button may end up wrong in this design. README.md explains each one.
  type Gap = UnknownOutcome | LateCopy | Reload

  // Server: the two SQLite tables, which survive a restart.
  var voters: Set[str]
  var board: Board

  // Network.
  var requests: Set[Message]
  var connected: Set[str]
  var stream: str -> List[Board] // snapshots on their way to each phone, oldest first

  // Phones.
  var screen: str -> Board
  var pressed: str -> bool   // myVotes: what the button shows
  var confirmed: str -> bool // the last vote the server accepted, as far as the phone heard
  var saved: str -> bool     // localStorage: what a reload shows
  var taps: str -> List[Tap]

  // Notes for the properties. No action uses them to decide.
  var added: str -> int       // how much each phone has added to the count
  var votesWhenAnswered: int
  var gaps: str -> Set[Gap]   // what has happened to each phone

  // A phone may start with a vote from an earlier visit.
  action init = {
    nondet already = PHONES.powerset().oneOf()
    val start = { votes: already.size(), answered: false }
    val own = PHONES.mapBy(p => already.contains(p))
    all {
      voters' = already,
      board' = start,
      requests' = Set(),
      connected' = PHONES,
      stream' = PHONES.mapBy(_ => []),
      screen' = PHONES.mapBy(_ => start),
      pressed' = own,
      saved' = own,
      taps' = PHONES.mapBy(_ => []),
      confirmed' = own,
      added' = PHONES.mapBy(p => if (already.contains(p)) 1 else 0),
      votesWhenAnswered' = 0,
      gaps' = PHONES.mapBy(_ => Set()),
    }
  }

  // ---------- Helpers ----------

  pure def isDone(t: Tap): bool = Set(Kept, RolledBack, Forgotten).contains(t.status)

  pure def setStatus(list: List[Tap], i: int, s: Status): List[Tap] =
    list.replaceAt(i, { ...list[i], status: s })

  // broadcaster.ts sendAll(): the full list to every open stream.
  def sendToAll(b: Board): str -> List[Board] =
    PHONES.mapBy(p => if (connected.contains(p)) stream.get(p).append(b) else stream.get(p))

  action serverUnchanged = all {
    voters' = voters,
    board' = board,
    added' = added,
    votesWhenAnswered' = votesWhenAnswered,
  }

  action streamsUnchanged = all {
    connected' = connected,
    stream' = stream,
    screen' = screen,
  }

  action votesUnchanged = all {
    pressed' = pressed,
    saved' = saved,
    confirmed' = confirmed,
  }

  action phonesUnchanged = all {
    votesUnchanged,
    taps' = taps,
    gaps' = gaps,
  }

  // ---------- The page: public/app.js ----------

  // vote.onclick: change the button first, then queue the request.
  // Possible even when `screen` says answered: a list that arrives while a finger is down
  // is not drawn yet, so the old button is still there.
  action tap(p: str, add: bool): bool = all {
    taps.get(p).length() < MAX_TAPS,
    pressed' = pressed.set(p, add),
    saved' = saved,
    confirmed' = confirmed,
    taps' = taps.set(p, taps.get(p).append({ add: add, attempt: 0, status: Waiting })),
    gaps' = gaps,
    requests' = requests,
    serverUnchanged,
    streamsUnchanged,
  }

  action tapButton(p: str): bool = tap(p, not(pressed.get(p)))

  // The button is redrawn 100 ms after a tap. A faster second tap repeats the first one.
  action tapBeforeRedraw(p: str): bool = {
    val list = taps.get(p)
    all {
      list.length() > 0,
      list[list.length() - 1].status != Forgotten,
      tap(p, list[list.length() - 1].add),
    }
  }

  // send() and the `voting` promise chain: the first try, or a retry.
  action sendRequest(p: str, i: int): bool = {
    val t = taps.get(p)[i]
    all {
      t.status == Waiting,
      ONE_AT_A_TIME implies 0.to(i - 1).forall(j => isDone(taps.get(p)[j])),
      taps' = taps.set(p, taps.get(p).replaceAt(i,
        { ...t, attempt: t.attempt + 1, status: Sent })),
      requests' = requests.union(
        Set({ phone: p, tap: i, attempt: t.attempt + 1, add: t.add })),
      votesUnchanged,
      gaps' = gaps,
      serverUnchanged,
      streamsUnchanged,
    }
  }

  // fetch throws TypeError: the request or its reply was lost. The phone cannot tell which,
  // and a copy may still be travelling.
  action retryAfterNetworkError(p: str, i: int): bool = {
    val t = taps.get(p)[i]
    all {
      Set(Sent, Accepted, Rejected).contains(t.status),
      t.attempt < MAX_ATTEMPTS,
      taps' = taps.set(p, setStatus(taps.get(p), i, Waiting)),
      votesUnchanged,
      gaps' = gaps,
      requests' = requests,
      serverUnchanged,
      streamsUnchanged,
    }
  }

  // The onclick handler ends. After the last unfinished tap, the button shows `confirmed`.
  action finishTap(p: str, i: int, result: Status, seen: Set[Gap]): bool = {
    val t = taps.get(p)[i]
    val after = setStatus(taps.get(p), i, result)
    val answer = if (result == Kept) t.add else confirmed.get(p)
    val button =
      if (ROLL_BACK_TO_CONFIRMED)
        (if (0.to(after.length() - 1).forall(j => isDone(after[j]))) answer else pressed.get(p))
      else if (result == RolledBack) not(t.add)
      else pressed.get(p)
    all {
      taps' = taps.set(p, after),
      confirmed' = confirmed.set(p, answer),
      pressed' = pressed.set(p, button),
      saved' = saved.set(p, if (ROLL_BACK_TO_CONFIRMED) answer else button),
      gaps' = gaps.set(p, gaps.get(p).union(seen)),
      requests' = requests,
      serverUnchanged,
      streamsUnchanged,
    }
  }

  // The third network error, or at any attempt an error status such as 502 from a proxy,
  // which send() does not retry. The server may or may not have stored the vote.
  action giveUp(p: str, i: int): bool = all {
    Set(Sent, Accepted, Rejected).contains(taps.get(p)[i].status),
    finishTap(p, i, RolledBack, Set(UnknownOutcome)),
  }

  action receiveAccepted(p: str, i: int): bool = all {
    taps.get(p)[i].status == Accepted,
    finishTap(p, i, Kept, Set()),
  }

  action receiveRejected(p: str, i: int): bool = {
    val t = taps.get(p)[i]
    all {
      t.status == Rejected,
      finishTap(p, i, RolledBack,
        // An earlier try of the same request may have been stored before the 409.
        if (t.attempt > 1) Set(UnknownOutcome) else Set()),
    }
  }

  // The page is opened again: the queue is gone, and localStorage decides the button.
  // Loading ends with the first snapshot, because there is no button before that.
  action reload(p: str): bool = all {
    pressed' = pressed.set(p, saved.get(p)),
    saved' = saved,
    confirmed' = confirmed,
    taps' = taps.set(p, taps.get(p).foldl([], (list, t) =>
      list.append(if (isDone(t)) t else { ...t, status: Forgotten }))),
    gaps' = if (taps.get(p).select(t => not(isDone(t))) == []) gaps
      else gaps.set(p, gaps.get(p).union(Set(Reload))),
    connected' = connected.union(Set(p)),
    stream' = stream.set(p, []),
    screen' = screen.set(p, board),
    requests' = requests,
    serverUnchanged,
  }

  // events.onmessage: replace the whole list. myVotes is not touched.
  action receiveSnapshot(p: str): bool = all {
    stream.get(p) != [],
    screen' = screen.set(p, stream.get(p).head()),
    stream' = stream.set(p, stream.get(p).tail()),
    connected' = connected,
    requests' = requests,
    serverUnchanged,
    phonesUnchanged,
  }

  // ---------- The network ----------

  action loseRequest(m: Message): bool = all {
    requests' = requests.exclude(Set(m)),
    serverUnchanged,
    streamsUnchanged,
    phonesUnchanged,
  }

  // Also covers the server dropping a phone that stopped reading.
  action dropStream(p: str): bool = all {
    connected.contains(p),
    connected' = connected.exclude(Set(p)),
    stream' = stream.set(p, []),
    screen' = screen,
    requests' = requests,
    serverUnchanged,
    phonesUnchanged,
  }

  // EventSource reconnects, or the page does when it becomes visible again. broadcaster.ts connect() sends the current list first.
  action reconnect(p: str): bool = all {
    not(connected.contains(p)),
    connected' = connected.union(Set(p)),
    stream' = stream.set(p, if (SNAPSHOT_ON_CONNECT) [board] else []),
    screen' = screen,
    requests' = requests,
    serverUnchanged,
    phonesUnchanged,
  }

  // ---------- The server: src/ ----------

  // usecase/vote.ts and changeVote() in question-repository.ts.
  // One step, because Node finishes a vote request without interruption.
  action handleRequest(m: Message): bool = {
    val t = taps.get(m.phone)[m.tap]
    val hadVote = voters.contains(m.phone)
    val accepted = not(board.answered)
    val changed = accepted and (not(COUNT_ONCE) or m.add != hadVote)
    val newVotes = if (not(changed)) board.votes
      else if (m.add) board.votes + 1
      else board.votes - 1
    val newBoard = { ...board, votes: newVotes }
    all {
      requests' = requests.exclude(Set(m)),
      voters' = if (not(accepted)) voters
        else if (m.add) voters.union(Set(m.phone))
        else voters.exclude(Set(m.phone)),
      board' = newBoard,
      added' = added.set(m.phone, added.get(m.phone) + newVotes - board.votes),
      votesWhenAnswered' = votesWhenAnswered,
      // The phone listens only to the reply of its current attempt.
      taps' = if (t.status == Sent and t.attempt == m.attempt)
          taps.set(m.phone, setStatus(taps.get(m.phone), m.tap,
            if (accepted) Accepted else Rejected))
        else taps,
      votesUnchanged,
      // Other late copies already carry the gap that ended their tap.
      gaps' = if (t.status == Kept and accepted and m.add != hadVote)
          gaps.set(m.phone, gaps.get(m.phone).union(Set(LateCopy)))
        else gaps,
      stream' = if (changed) sendToAll(newBoard) else stream,
      connected' = connected,
      screen' = screen,
    }
  }

  // usecase/mark-answered.ts. Repeating it changes nothing, so once is enough.
  action markAnswered = {
    val newBoard = { ...board, answered: true }
    all {
      not(board.answered),
      board' = newBoard,
      votesWhenAnswered' = board.votes,
      stream' = sendToAll(newBoard),
      voters' = voters,
      added' = added,
      connected' = connected,
      screen' = screen,
      requests' = requests,
      phonesUnchanged,
    }
  }

  // main.ts SIGTERM or a crash: streams and replies are gone, the database stays.
  // Each waiting phone then sees a network error or a 502.
  action restart = all {
    connected' = Set(),
    stream' = PHONES.mapBy(_ => []),
    screen' = screen,
    taps' = PHONES.mapBy(p => taps.get(p).foldl([], (done, t) => done.append(
      if (t.status == Accepted or t.status == Rejected) { ...t, status: Sent } else t))),
    votesUnchanged,
    gaps' = gaps,
    requests' = requests,
    serverUnchanged,
  }

  action step = any {
    {
      nondet p = PHONES.oneOf()
      any {
        tapButton(p),
        tapBeforeRedraw(p),
        reload(p),
        receiveSnapshot(p),
        dropStream(p),
        reconnect(p),
      }
    },
    {
      nondet p = PHONES.oneOf()
      nondet i = 0.to(MAX_TAPS - 1).oneOf()
      all {
        i < taps.get(p).length(),
        any {
          sendRequest(p, i),
          retryAfterNetworkError(p, i),
          giveUp(p, i),
          receiveAccepted(p, i),
          receiveRejected(p, i),
        },
      }
    },
    {
      nondet m = requests.oneOf()
      any { handleRequest(m), loseRequest(m) }
    },
    markAnswered,
    restart,
  }

  // ---------- Properties: what docs/api.md and docs/invariants.md promise ----------

  val countEqualsVoters = board.votes == voters.size()

  val onePhoneAddsAtMostOne = PHONES.forall(p => added.get(p) <= 1)

  val answeredCountIsFrozen = board.answered implies board.votes == votesWhenAnswered

  def screenUpToDate(p: str): bool = connected.contains(p) and stream.get(p) == []

  def nothingInFlight(p: str): bool = and {
    screenUpToDate(p),
    taps.get(p).select(t => not(isDone(t))) == [],
    requests.forall(m => m.phone != p),
  }

  val settledScreenShowsServer = PHONES.forall(p =>
    screenUpToDate(p) implies screen.get(p) == board)

  def buttonAgrees(p: str): bool = pressed.get(p) == voters.contains(p)

  // The button agrees with the stored vote unless one of `known` has happened to this phone.
  def buttonAgreesUnless(known: Set[Gap]): bool = PHONES.forall(p =>
    nothingInFlight(p) implies (buttonAgrees(p) or gaps.get(p).intersect(known) != Set()))

  val settledButtonAgrees =
    buttonAgreesUnless(Set(UnknownOutcome, LateCopy, Reload))

  // A reload must not show a vote that the server never accepted.
  val savedVoteWasAccepted = PHONES.forall(p => saved.get(p) implies confirmed.get(p))

  // ---------- Known gaps: leave one out of the list above, and a counterexample must appear ----------

  val gapUnknownOutcome = buttonAgreesUnless(Set(LateCopy, Reload))
  val gapLateCopy = buttonAgreesUnless(Set(UnknownOutcome, Reload))
  val gapReload = buttonAgreesUnless(Set(UnknownOutcome, LateCopy))

  // ---------- Witnesses: "this never happens". TLC must prove each one wrong ----------

  // Needs two phones.
  val neverBothVotesOnEveryScreen = not(PHONES.forall(p =>
    nothingInFlight(p) and screen.get(p).votes == 2 and
      taps.get(p).select(t => t.status == Kept and t.add) != []))

  val neverRetryOfStoredVote = not(PHONES.exists(p => taps.get(p).select(t =>
    t.status == Waiting and t.attempt > 0 and t.add and voters.contains(p)) != []))

  val neverAnsweredWhileVoteTravels = not(board.answered and requests != Set())

  val neverStaleScreenWhileOffline = not(PHONES.exists(p =>
    not(connected.contains(p)) and screen.get(p) != board))

  val neverSecondTapQueued = not(PHONES.exists(p => taps.get(p).length() == 2 and
    taps.get(p)[0].status == Sent and taps.get(p)[1].status == Waiting))

  val neverCleanRollBack = not(PHONES.exists(p => nothingInFlight(p) and
    gaps.get(p) == Set() and taps.get(p).select(t => t.status == RolledBack) != []))
}

// The app as it is: one phone that taps twice and tries each request three times.
module onePhone {
  import liveQa(
    COUNT_ONCE = true, ONE_AT_A_TIME = true, SNAPSHOT_ON_CONNECT = true, ROLL_BACK_TO_CONFIRMED = true,
    PHONES = Set("A"), MAX_TAPS = 2, MAX_ATTEMPTS = 3).*
}

// The app as it is: two phones that share the count. Smaller limits keep the search short.
module twoPhones {
  import liveQa(
    COUNT_ONCE = true, ONE_AT_A_TIME = true, SNAPSHOT_ON_CONNECT = true, ROLL_BACK_TO_CONFIRMED = true,
    PHONES = Set("A", "B"), MAX_TAPS = 1, MAX_ATTEMPTS = 2).*
}

// Broken on purpose: every request moves the count, as in the starting app.
module countEveryRequest {
  import liveQa(
    COUNT_ONCE = false, ONE_AT_A_TIME = true, SNAPSHOT_ON_CONNECT = true, ROLL_BACK_TO_CONFIRMED = true,
    PHONES = Set("A"), MAX_TAPS = 2, MAX_ATTEMPTS = 3).*
}

// Broken on purpose: a quick second tap does not wait for the first.
module noRequestQueue {
  import liveQa(
    COUNT_ONCE = true, ONE_AT_A_TIME = false, SNAPSHOT_ON_CONNECT = true, ROLL_BACK_TO_CONFIRMED = true,
    PHONES = Set("A"), MAX_TAPS = 2, MAX_ATTEMPTS = 3).*
}

// Broken on purpose: a reconnected phone waits for the next change.
module noSnapshotOnReconnect {
  import liveQa(
    COUNT_ONCE = true, ONE_AT_A_TIME = true, SNAPSHOT_ON_CONNECT = false, ROLL_BACK_TO_CONFIRMED = true,
    PHONES = Set("A"), MAX_TAPS = 2, MAX_ATTEMPTS = 3).*
}

// Broken on purpose: a failed tap undoes only itself, and every button is saved.
module undoSingleTap {
  import liveQa(
    COUNT_ONCE = true, ONE_AT_A_TIME = true, SNAPSHOT_ON_CONNECT = true, ROLL_BACK_TO_CONFIRMED = false,
    PHONES = Set("A"), MAX_TAPS = 2, MAX_ATTEMPTS = 3).*
}
