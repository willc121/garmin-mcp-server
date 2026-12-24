# Garmin Health MCP Server

Query your Garmin health data in plain English through Claude Desktop.

**[Live Demo & Full Writeup →](https://willchung.io/garmin_mcp)**

It reads live from Garmin, so there's no export to wait for and no database to keep up to date.

## Quick Start

### Prerequisites

- Node.js 18+
- Claude Desktop
- A Garmin Connect account

### 1. Get your Garmin key

Garmin opened a Personal API in October 2026. It's read-only and only covers your own data.

- Go to [Personal API Key](https://connect.garmin.com/app/settings/personalApiToken) in Garmin Connect
- Select **Create Key** and pick how long it lasts (30 days to a year)
- Copy the key. Garmin only shows it once

### 2. Save it

Put the key, and nothing else, in `~/.config/garmin/connect-personal-api-key`. On a Mac, copy the key and run:
```bash
mkdir -p ~/.config/garmin
pbpaste > ~/.config/garmin/connect-personal-api-key
chmod 600 ~/.config/garmin/connect-personal-api-key
```

You can also set `GARMIN_PERSONAL_API_KEY`, which wins if you have both. [Garmin's own client](https://github.com/garmin/connect-personal-api-python) looks in the same two places.

Treat the key like a password. Garmin's terms make it personal to you, for apps you run for yourself.

### 3. Install
```bash
git clone https://github.com/willc121/garmin-mcp-server.git
cd garmin-mcp-server
npm install
npm run build
```

### 4. Add it to Claude Desktop

Add to your Claude Desktop config:

**macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`  
**Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
```json
{
  "mcpServers": {
    "garmin": {
      "command": "node",
      "args": ["/absolute/path/to/garmin-mcp-server/dist/index.js"]
    }
  }
}
```

Restart Claude Desktop. The Garmin connector should appear in your connectors menu.

## Available Tools

| Tool | Description |
|------|-------------|
| `get_health_summary` | Headline numbers from everything below |
| `get_activities` | Workouts by type and by year, plus single workouts and the longest ones |
| `get_training_load` | The last 7 days against the average week of the last 4 |
| `get_hrv` | Overnight HRV against your usual range |
| `get_sleep` | Hours, sleep score and trend |
| `get_vo2max` | VO2 max history and trends for running and cycling |
| `get_heart_rate_zones` | Personalized HR training zones |

## Example Queries
```
What's my VO2 max?
```
```
Am I overtraining?
```
```
How did my marathon go?
```
```
Compare my running vs cycling this year
```
```
How has what I do changed over the years?
```

## Your Data

- Your key only ever goes to Garmin, and nothing is saved to disk.
- Claude sees the numbers it needs to answer you. GPS, place names and workout titles are left out.
- When Garmin has no data for something, the answer says so instead of showing a zero.

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Connector doesn't appear | Check JSON syntax, use absolute path, fully restart Claude |
| Garmin didn't accept the API key | It has probably expired. Create a new one and save it over the old one |
| My last workout is missing | Sync your watch. Recent days are checked again every 5 minutes |
| It says it isn't finished yet | Garmin only answers 100 requests a minute, and years of sleep need more. Ask again and it carries on |
| No race predictions | Garmin's API doesn't offer them |

## Tests

`npm test` runs against a fake Garmin with made-up data, so you don't need a key.

## License

MIT

---

<sub>🏃 Powered by questionable cardio and an unhealthy amount of VO2 max anxiety. No treadmills were harmed in the making of this server.</sub>
