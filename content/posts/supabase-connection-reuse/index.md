+++
title = "Supabase's postgres-meta takes 43 ms to answer a 1 ms question"
description = "Why a tiny request to an open source Supabase service spends 42 of its 43 ms on opening and warming up a new database connection, and what happens if you keep that connection open. With a toy simulator and real benchmark numbers."
date = 2026-12-27T00:00:00+05:30
tags = ['supabase', 'postgres', 'performance', 'open-source']
theme = "sky"
+++

I was looking for ways to speed up [postgres-meta](https://github.com/supabase/postgres-meta), an open source project by Supabase. One of its simplest requests took **43 ms**. The database needed about **1 ms** to answer it.

This post is about the other 42. You don't need to know anything about databases to follow along.

# The three characters

- **The app.** Something a person clicks on. It wants to know things like "which tables do I have?"
- **postgres-meta.** The middleman. It takes that question over the web, asks the database, and passes the answer back.
- **Postgres.** The database. It has all the answers.

To ask Postgres anything, you first need a **connection**. Think of it as a phone call: you dial, someone picks up, and then you can talk.

# What happens today

Imagine calling a helpline with ten small questions. You dial, wait, get a new person who has to find the right manual, ask *one* question, and hang up. Then you dial again for the second question.

That is how postgres-meta works today. Every request gets a new phone call, and every call is answered by a brand new worker inside Postgres.

Step through one request below, then switch to "keep the line open" and do it again.

{{< viz kind="call" fig="1" title="One question, start to finish" alt="Step by step comparison of one request with a new connection and with a reused connection" caption="Times are medians I measured for the `GET /schemas` query. The full request takes 43.1 ms today and 1.5 ms with reuse, which also includes the web part." >}}

Dialling takes about 16 ms. The bigger cost surprised me: the new worker's **first** answer takes about 26 ms, because it starts with an empty memory and has to look everything up. Ask that same worker again and it takes about 1 ms.

Then we hang up, and that warmed-up worker is gone.

# The fix: don't hang up

Keep a few calls open. When a question comes in, use a line that is free. When you're done, put it back for the next person.

That's the whole idea. Programmers call it a **connection pool**. The version I tried keeps at most 5 lines open per pool.

# What if many people ask at once?

This is where it gets fun. Pick how many people click at the same moment, and press send.

{{< viz kind="rush" fig="2" title="Toy simulator: everyone clicks at once" alt="Simulation of many simultaneous requests with and without connection reuse" caption="A toy, not a recording. It plays in slow motion and assumes the database works on 3 requests at a time, 43.1 ms each today and 1.5 ms each with reuse, with the 5 lines already open. I picked 3 because it matches the speeds I measured with 50 people." >}}

Try 150. Postgres only allows a limited number of calls at once, 100 in my setup. Today everybody dials separately, so some people get turned away with `sorry, too many clients already`. With reuse, they all share 5 lines and wait a very short time.

I saw this in the real test too. With 150 clients asking non-stop for 5 seconds, 426 of 706 requests failed on the current code. With reuse, none did.

# The catch: leftovers

If you share a phone line, the next person must not inherit your conversation.

Say someone tells the database "treat me as a guest from now on". If the line goes back to the pool like that, the next person is a guest too, and has no idea why things are failing.

{{< viz kind="leftover" fig="3" title="Why a shared line needs a wipe" wide="false" alt="Demonstration of leftover settings on a shared connection, with and without cleanup" caption="The wipe is a real Postgres command, `DISCARD ALL`. It costs about 0.25 ms." >}}

So the rule is:

- the question worked, nothing is half finished, and the wipe worked: **keep the line**
- anything else: **hang up**, exactly like today

# So how much faster is it?

{{< viz kind="bench" fig="4" title="Before and after" alt="Bar charts comparing the current code with connection reuse across ten endpoints" caption="Real benchmark over HTTP. Time is the median of 200 requests, one at a time. Requests per second and open connections are with 50 clients for 5 seconds each." >}}

The same time numbers as a table:

| Request | Today | With reuse | Faster by |
|---|---|---|---|
| Run `select 1` | 21.9 ms | 0.7 ms | 30x |
| List schemas | 43.1 ms | 1.5 ms | 28x |
| List policies | 52.3 ms | 2.7 ms | 19x |
| Postgres version | 39.5 ms | 2.8 ms | 14x |
| List roles | 51.0 ms | 3.7 ms | 14x |
| List types | 64.6 ms | 8.8 ms | 7.3x |
| List functions | 74.1 ms | 16.1 ms | 4.6x |
| List columns | 85.6 ms | 23.3 ms | 3.7x |
| List tables, no columns | 111.8 ms | 44.9 ms | 2.5x |
| List tables | 237.5 ms | 160.8 ms | 1.5x |

Look at the last row. Listing tables barely improves, because there the *question itself* is slow. Keeping the line open saves you the dialling. It can't make a hard question easy.

# Please don't quote the 30x

- Everything ran on one Mac, with Postgres 14 inside Docker. Dialling costs a different amount on a Linux server or over the internet.
- I haven't tested it with an external pooler like PgBouncer, or with lots of different databases at once.

It also isn't finished:

- If an open line dies quietly, the next person to pick it up gets an error. Simple reads could retry once.
- The limit of 5 is per pool, not per database, so one database can still end up with more lines than you'd expect.
- If all 5 lines stay busy for too long, the next person is told to come back later. Today they would just dial their own.

# Someone already tried this

The maintainers [added connection caching](https://github.com/supabase/postgres-meta/pull/162) in March 2023 and [took it out](https://github.com/supabase/postgres-meta/pull/553) two weeks later, saying they'd add it back once they were ready to load test it.

So I opened [an issue](https://github.com/supabase/postgres-meta/issues/1199) with these numbers and asked if they still want it. For now this is a prototype, not something you can switch on.

If you remember one thing: before making the question faster, check how long you spend dialling.
