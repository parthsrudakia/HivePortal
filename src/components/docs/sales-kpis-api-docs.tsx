import { Section, Code, CodeBlock, ParamTable } from "@/components/api-docs";

/**
 * Sales KPIs API reference — served on the PUBLIC /developers page, so
 * example payloads must stay fictional. The API lives in
 * src/app/api/sales-kpis/ — keep this in sync.
 */
export function SalesKpisApiDocs() {
  return (
    <>
      <Section title="Authentication">
        <p>
          Bearer token in the <Code>Authorization</Code> header — the{" "}
          <Code>SALES_KPIS_API_KEY</Code> environment value, separate from
          every other API&apos;s key. If the key isn&apos;t configured the API
          responds <Code>503</Code>; a missing or wrong token gets{" "}
          <Code>401</Code>.
        </p>
        <p>
          An agent may instead be given its own key (
          <Code>SALES_KPIS_AGENT_KEYS</Code>). It is sent the same way, but it
          may only post with its own <Code>agent</Code> value (anything else
          gets <Code>403</Code> and nothing is saved), and both{" "}
          <Code>GET</Code> calls list only that agent&apos;s accounts.
        </p>
      </Section>

      <Section title="POST /api/sales-kpis">
        <p>
          One account per call. Accounts are told apart by{" "}
          <Code>account_name</Code> (case and extra spaces ignored), so always
          send the same name for the same account.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          <li>
            <strong>First call:</strong> send every past day you have in{" "}
            <Code>days</Code> (up to 3000 per call; split older history across
            calls if you have more).
          </li>
          <li>
            <strong>After that:</strong> send only new days. Re-sending a day
            for the same account + platform + agent replaces it, so it&apos;s
            safe to re-send the last few days when their numbers change.
          </li>
          <li>
            Use <Code>GET</Code> below to see the last day stored for each
            account and resume from there.
          </li>
        </ul>
        <CodeBlock>{`curl -X POST https://your-portal-domain/api/sales-kpis \\
  -H "Authorization: Bearer $SALES_KPIS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "account_name": "Sample Agent",
    "agent": "grok",
    "platform": "ExampleListings",
    "days": [
      {
        "date": "2026-01-05",
        "leads": 4,
        "first_reply_hours": 1.5,
        "replies_sent": 9,
        "handoffs": 1,
        "followed_up": 2,
        "never_answered": 0,
        "leads_by_address": [
          { "address": "Sample St", "ad_ref": "100000001", "unit_style": "Private room", "leads": 3, "handoffs": 1 },
          { "address": "100 Example St", "unit": "4B", "unit_style": "Studio", "leads": 1, "handoffs": 0 }
        ]
      }
    ],
    "listings": [
      {
        "address": "Sample St", "ad_ref": "100000001", "unit_style": "Private room",
        "listed_on": "2025-12-20", "price": 1450,
        "price_changes": [{ "date": "2026-01-03", "from": 1500, "to": 1450 }]
      },
      { "address": "100 Example St", "unit": "4B", "unit_style": "Studio", "listed_on": "2025-12-01", "deactivated_on": "2026-01-05" }
    ],
    "open": {
      "waiting_on_us": [
        { "lead": "Alex P.", "days_waiting": 2, "address": "Sample Tower" }
      ],
      "never_answered_leads": [
        { "lead": "Jordan K.", "received_at": "2026-01-04" }
      ]
    }
  }'`}</CodeBlock>
        <ParamTable
          header={["Field", "Content", ""]}
          rows={[
            ["account_name", "required — whose account the leads came in on; the account's identity. Max 100 chars", ""],
            ["agent", "required — which agent measured it, e.g. grok; max 60 chars", ""],
            ["platform", "optional — where the leads came in, max 60 chars", ""],
            ["days[].date", "required — the day the numbers cover, YYYY-MM-DD; each date once per call", ""],
            ["days[].leads", "required — leads received that day (0 is fine)", ""],
            ["days[].first_reply_hours", "average time to first reply for that day's leads, in hours", ""],
            ["days[].replies_sent", "replies we sent that day", ""],
            ["days[].handoffs", "of that day's leads, how many were handed to Vinny by sharing his number", ""],
            ["days[].followed_up", "of that day's leads, how many got a follow-up", ""],
            ["days[].rejected", "of that day's leads, how many the team has labelled Rejected after vetting", ""],
            ["days[].never_answered", "of that day's leads, how many have had no reply from us", ""],
            ["days[].leads_by_address", "that day's leads per unit: [{ address, ad_ref?, leads, handoffs?, rejected? }] — address is the building, unit the exact unit or room, unit_style the kind of unit, handoffs that unit's leads given Vinny's number (qualified leads)", ""],
            ["listings", "right now: every ad the account runs or ran — [{ address, unit?, unit_style?, listed_on, deactivated_on?, price?, price_changes? }]. listed_on = date last listed; deactivated_on = date taken down (leave out while live)", ""],
            ["listings[].price_changes", "every price change with its date: [{ date, from?, to, note? }]. The portal compares leads per week before and after each", ""],
            ["open.waiting_on_us", "right now: threads where the renter wrote last and we haven't answered — [{ lead, days_waiting, address?, last_message_at? }]", ""],
            ["open.never_answered_leads", "right now: leads who never got a reply — [{ lead, address?, received_at? }]", ""],
            ["open.as_of", "optional ISO timestamp for the open lists; defaults to now", ""],
          ]}
        />
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          <li>
            Send at least one of <Code>days</Code>, <Code>open</Code> or{" "}
            <Code>listings</Code>.
            Unknown fields are rejected and nothing is saved. Days before
            the measurement start date are refused with a <Code>400</Code>.
          </li>
          <li>
            Send counts, not rates: the portal works out handoff and follow-up
            rates (÷ leads), replies per day and average first-reply time over
            whatever date range is being viewed.
          </li>
          <li>
            <Code>open</Code> replaces the previous open lists for that account
            + platform + agent; leave it out to keep them as they are.{" "}
            <Code>listings</Code> works the same way, so always send the full
            list including deactivated ads.
          </li>
          <li>
            When the ad hides the building or unit number, send the street
            address the ad shows as <Code>address</Code> and the listing
            site&apos;s ad number as <Code>ad_ref</Code>. The portal groups by
            the street address — ads on the same street are one line — and
            keeps the ad number only for reference.
          </li>
        </ul>
        <p>
          Response:{" "}
          <Code>{`{ "account_name", "platform", "agent", "saved_days", "first_day", "last_day", "open_updated", "listings_saved" }`}</Code>
          . A <Code>400</Code> lists the offending fields in{" "}
          <Code>issues</Code>.
        </p>
      </Section>

      <Section title="POST /api/sales-kpis/activity">
        <p>
          The raw feed: send what happened on the listing site and nothing you
          counted yourself. The portal works out every KPI from it with one
          rule set, so every account is measured the same way. One account per
          call, same key and same <Code>account_name</Code> rule as above.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          <li>
            <strong>Each run:</strong> call <Code>GET</Code> below, then send
            every conversation that has a message, or a label change, after the{" "}
            <Code>last_message_at</Code> it returns. An account that isn&apos;t
            listed has nothing stored: send every conversation.
          </li>
          <li>
            Sending a conversation or a message again changes nothing, so when
            in doubt send more. Send a conversation with all its messages, or
            only its new ones; messages are only ever added.
          </li>
          <li>
            A conversation&apos;s header (<Code>lead</Code>,{" "}
            <Code>address</Code>, <Code>rejected</Code>, …) is replaced by the
            latest send, so always send it in full.
          </li>
        </ul>
        <CodeBlock>{`curl -X POST https://your-portal-domain/api/sales-kpis/activity \\
  -H "Authorization: Bearer $SALES_KPIS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "account_name": "Sample Agent",
    "agent": "grok",
    "platform": "ExampleListings",
    "threads": [
      {
        "thread_id": "conv-1001",
        "lead": "Jordan Sample",
        "address": "Sample St",
        "ad_ref": "100000001",
        "unit_style": "Private room",
        "rejected": false,
        "messages": [
          { "id": "m1", "direction": "in",  "sent_at": "2026-01-05T10:00:00-05:00", "text": "Is the room still available?" },
          { "id": "m2", "direction": "out", "sent_at": "2026-01-05T10:00:04-05:00", "text": "Thanks for your message.", "auto": true },
          { "id": "m3", "direction": "out", "sent_at": "2026-01-05T12:00:00-05:00", "text": "Yes. Please text 555-0100 to book a viewing." }
        ]
      }
    ]
  }'`}</CodeBlock>
        <ParamTable
          header={["Field", "Meaning", ""]}
          rows={[
            ["account_name", "required — the account, same name every time; max 100 chars", ""],
            ["agent", "required — which agent is sending, e.g. grok; max 60 chars", ""],
            ["platform", "optional — where the leads came in, max 60 chars", ""],
            ["threads[].thread_id", "required — the site's own conversation id, or the conversation's URL; must stay the same for the life of the conversation; each once per call", ""],
            ["threads[].lead", "required — the renter's name as the site shows it", ""],
            ["threads[].lead_id", "the site's own id for the renter, or their profile URL: the same value on every conversation that person starts", ""],
            ["threads[].address", "the street address shown on the ad the renter wrote about", ""],
            ["threads[].ad_ref", "the listing site's ad number (or the ad's URL)", ""],
            ["threads[].unit / unit_style", "the exact unit or room, and the kind of unit, when known", ""],
            ["threads[].rejected", "true while the conversation carries the team's Rejected label; false or left out otherwise", ""],
            ["threads[].rejected_at", "optional ISO timestamp of when it was labelled", ""],
            ["threads[].messages[].id", "the site's message id. Leave it out if the site has none: the portal then tells messages apart by direction, time and text", ""],
            ["threads[].messages[].direction", "required — \"in\" when the renter wrote, \"out\" when we wrote", ""],
            ["threads[].messages[].sent_at", "required — ISO timestamp with an offset, e.g. 2026-01-05T10:00:00-05:00", ""],
            ["threads[].messages[].text", "required — the message exactly as sent", ""],
            ["threads[].messages[].approx_time", "true when the site showed only the date. Put the date in sent_at with 12:00:00 Eastern, adding one second per message to keep their order; the message counts on its day but not in first-reply timing", ""],
            ["threads[].messages[].auto", "true for the site's automatic reply; it never counts as a reply from us", ""],
            ["listings", "same as on POST /api/sales-kpis: every ad the account runs or ran", ""],
          ]}
        />
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          <li>
            Send at least one of <Code>threads</Code> or <Code>listings</Code>.
            Up to 1000 conversations and 2000 messages per conversation in one
            call; split a larger backlog across calls. Unknown fields are
            rejected and nothing is saved.
          </li>
          <li>
            Do not send counts, rates or daily totals here. A handoff is
            detected from our own message carrying the handoff phone number, so
            send message text unedited.
          </li>
        </ul>
        <p>
          Response:{" "}
          <Code>{`{ "account_name", "platform", "agent", "saved_threads", "saved_messages", "listings_saved" }`}</Code>
          . A <Code>400</Code> lists the offending fields in{" "}
          <Code>issues</Code>.
        </p>
      </Section>

      <Section title="GET /api/sales-kpis/activity">
        <p>
          Every account on file as <Code>{`{ "accounts": [ … ] }`}</Code>, each
          with <Code>account_name</Code>, <Code>platform</Code>,{" "}
          <Code>agent</Code>, <Code>threads</Code> (conversations stored),{" "}
          <Code>last_message_at</Code> (time of the newest message stored;{" "}
          <Code>null</Code> when none) and <Code>last_received_at</Code>.{" "}
          <Code>?account=</Code> narrows to one account name.
        </p>
      </Section>

      <Section title="GET /api/sales-kpis">
        <p>
          Every account on file as <Code>{`{ "accounts": [ … ] }`}</Code>, each
          with <Code>account_name</Code>, <Code>platform</Code>,{" "}
          <Code>agent</Code>, <Code>last_day</Code> (the newest day stored),{" "}
          <Code>open_as_of</Code>, <Code>listings_as_of</Code> and{" "}
          <Code>last_received_at</Code>.{" "}
          <Code>?account=</Code> narrows to one account name. An account
          that isn&apos;t listed has no history yet — send it all.
        </p>
      </Section>
    </>
  );
}
