# Blanket Run

**Warmth where it is needed first.**

Blanket Run helps a volunteer group turn donated blankets and jackets into useful deliveries on cold nights. It ranks shelters by urgency, suggests where available stock should go, and stops two volunteers from claiming the same bundle.

Built solo by Subha for AWS Winter Hacks 2026 (started December 17, 2026).

**Live demo:** https://blanket-run-xi3b5w.amplify.app

> The demo runs on made-up sample data. Anyone with the link can claim bundles and add requests, so please don't enter real personal details.

## The problem

On a cold night, a volunteer coordinator may have blankets at several collection points and requests from several shelters. Working out who needs what, who is most at risk and which volunteer has already taken a pickup usually means phone calls and messages. Blanket Run puts stock, needs and claims in one place.

This problem description is our assumption. I have not yet tested it with a real volunteer group.

## What it does

- **Shelter requests:** a shelter enters its name, city, headcount, how many people lack warm items, and whether children or elderly people are present.
- **Real weather:** the backend looks up the city and fetches the forecast low (Open-Meteo), so nobody types a temperature by hand.
- **Urgency score:** each shelter gets a score out of 100 (see below) and the list is ranked.
- **Suggested delivery plan:** available stock is matched to shelters from most to least urgent, with the reason visible.
- **Safe claims:** a volunteer claims a bundle, then marks it delivered. If two volunteers claim at the same moment, only one succeeds.
- **Expiring claims:** an unfinished claim expires after 2 minutes (a short demo value) and the bundle becomes available again.
- **Summary strip:** people without warm items, items available, critical shelters and delivered bundles, calculated from the stored data.

## How urgency is scored

| Factor | Points |
|---|---|
| Forecast low below 10°C | 40 |
| Forecast low 10 to 15°C | 20 |
| Share of people without warm items | up to 40 (people without ÷ total people × 40) |
| Children or elderly present | 20 |

Ties are broken by the older request. A score of 75 or more is shown as critical. These weights are my own starting assumption, not an official standard.

## Architecture

```mermaid
flowchart LR
    User[Browser] --> Amplify[AWS Amplify: React site]
    Amplify -->|HTTPS| Lambda[AWS Lambda via Function URL]
    Lambda --> Bundles[(DynamoDB: BlanketRunBundles)]
    Lambda --> Shelters[(DynamoDB: BlanketRunShelters)]
    Lambda --> Weather[Open-Meteo API]
    Scheduler[EventBridge Scheduler: every minute] --> Lambda
```

## Where AWS fits

| Service | What it does here |
|---|---|
| **AWS Amplify** | Builds the React app from GitHub and hosts it. Every push to `main` redeploys. |
| **AWS Lambda** | All backend logic: reading stock and shelters, validating and saving requests, claiming and delivering bundles, and releasing expired claims. Exposed through a Lambda Function URL. |
| **Amazon DynamoDB** | Two tables, `BlanketRunBundles` and `BlanketRunShelters`. A conditional write makes each claim all-or-nothing. |
| **Amazon EventBridge Scheduler** | Invokes the Lambda every minute so expired claims are released even when nobody is using the site. |
| **AWS IAM** | The Lambda role can only read and write these two tables. |
| **Amazon CloudWatch** | Lambda logs and metrics, used to confirm the schedule runs. |

Region: Asia Pacific (Mumbai), `ap-south-1`.

## How double claims are prevented

A claim is a DynamoDB update with a condition: change the status to `claimed` **only if** the bundle is still `available` (or its previous claim has expired). DynamoDB checks the condition and writes in one step, so when two volunteers click at the same time, one succeeds and the other gets a refusal message. The code is in [`backend/index.mjs`](backend/index.mjs).

## What I tested

- Two browser windows claiming the same bundle: one succeeded, the other was refused.
- A claim left alone for 2 minutes returned to available.
- The scheduled cleanup ran from EventBridge (visible in Lambda monitoring).
- A request with only a city name returned a real forecast low.
- The site works on desktop and on a phone.

I did not write automated tests.

## Limitations

- Stock, shelters and weather-based scores are **sample data** for the demo.
- The Function URL has no sign-in, so anyone with the link can change the data. A real deployment would need authentication, for example Amazon Cognito, with separate roles for coordinators and volunteers.
- The delivery plan assumes one blanket or jacket per person and ignores distance between collection points and shelters.
- A shelter can be partly served when stock runs short; a coordinator is expected to review the plan.
- I wanted an AI feature to read free-text requests, but Amazon Bedrock model access was blocked on my account, so there is no AI component.

## Run it locally

Requires Node.js 20 or later.

```bash
git clone https://github.com/subha7sn/blanket-run.git
cd blanket-run
npm install
```

Create a file named `.env.local` in the project folder containing your backend address:

```
VITE_API_URL=https://YOUR-FUNCTION-URL.lambda-url.ap-south-1.on.aws/
```

Then start the app:

```bash
npm run dev
```

## Set up the backend

1. Create two DynamoDB tables in `ap-south-1`, each with a string partition key named `id`: `BlanketRunBundles` and `BlanketRunShelters`.
2. Create a Lambda function (Node.js runtime, 10 second timeout) and paste in `backend/index.mjs`.
3. Give its role permission to `Scan` and `UpdateItem` on the bundles table and `Scan` and `PutItem` on the shelters table.
4. Enable a Function URL with CORS allowing your site's origin.
5. Create an EventBridge Scheduler rule that runs every minute with the payload `{ "source": "blanket-run.sweep" }`.
6. Add bundle items (`id`, `item`, `quantity`, `place`, `status: "available"`) to the bundles table.

## Project structure

```
backend/index.mjs   Lambda function (API and scheduled cleanup)
src/App.jsx         React app: form, ranking, plan, pickups
src/App.css         Styling
```

## AI tools used

I built this with help from AI assistants: **Claude** (Anthropic) and **ChatGPT** (OpenAI). They helped with planning and explained concepts, and they wrote much of the code, which I ran, tested and debugged myself.

## Credits

- Weather data by [Open-Meteo.com](https://open-meteo.com/).
- Built with React, Vite and AWS.
