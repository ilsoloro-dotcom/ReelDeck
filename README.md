# ReelDeck

I wanted a way to change the boot and sleep animations on my Steam Deck without leaving Game Mode. I also wanted the damn sleep animation to actually finish playing. So I made a Decky plugin.

[**Download ReelDeck 0.5.2**](downloads/ReelDeck-0.5.2.zip?raw=1) · [What's changed](CHANGELOG.md)

> **Disclaimer** — Yes, I vibe coded this with Codex. I tested it on my own Steam Deck OLED running SteamOS 3.9.10. I have no idea what the next Steam update is going to break. If something goes wrong, tell me what you picked, what happened and which SteamOS version you're on.

## Getting it on your Deck

1. You'll need [Decky Loader](https://decky.xyz/). Download the ZIP above and leave it zipped.
2. In Game Mode, press the **…** button, open Decky and go to its settings.
3. Enable **Developer Mode**, then open the developer menu and choose **Install Plugin from ZIP**.
4. Pick `ReelDeck-0.5.2.zip` from Downloads and open ReelDeck.

If Steam keeps playing the old animation, restart Steam once. It caches which movie files exist.

## Finding something to play

**Browse Steam Deck Repo** opens [Steam Deck Repo](https://steamdeckrepo.com/) in a full-screen browser. Use the D-pad to move around, **A** to open a clip and **B** to go back. You can search by title or creator, preview a clip and download it straight to the Deck. Credit for the animations goes to the people who made them.

Already have your own WebMs? Drop them in `~/.local/share/Steam/config/uioverrides/movies/`. They'll show up next to your downloads.

## Why are there two suspend options?

Sometimes you hit the power button and the Deck goes straight to sleep. That's **Suspend**. Sometimes Steam shows a little spinner first, like when it's waiting for a cloud sync. That's **Suspend after spinner**. You can just pick the same video for both.

A few things worth knowing before you put a 17-second video on there…

- **Play full suspend clips** makes the Deck wait for the animation before sleeping, up to 20 seconds. Turn it off if you'd rather have Steam use its usual timing.
- **Play startup movie on wake** is Steam's own setting. Switch it off if you only want the intro when you boot up.
- Each slot has its own scaling. **Fit** keeps the whole picture, **Fill** crops the edges, **Stretch** changes the proportions and **Zoom** punches in another 20%. If your video is already 1280 × 800, the first three will look identical on the Deck.

## Removing stuff

Open **Manage downloads** to see what's taking up space. If a clip is in use, reset its slots before deleting it.

Removing ReelDeck entirely? Set all three animations back to **Steam default** first, then uninstall it through Decky. Your downloads and cache stay in `~/.local/share/reeldeck`. Steam also remembers your wake setting.

## If you want to mess with the code

The frontend lives in `dist/index.js` and the Python backend is in `main.py`. I used the FFmpeg tools that came with SteamOS. You don't need npm to build it.

Run `python3 -B test.py` for the offline tests and `python3 build.py` to make the ZIP. The build script won't overwrite an existing ZIP in Downloads.

— jetzoo
