# steep-ravine-for-noaj

# Steep Ravine Tide Watch

A mobile-friendly, static web page that tracks when Steep Ravine Hot Springs
(Marin Tidal Hot Springs, near Stinson Beach, CA) is likely to be accessible.

It pulls live data from two free, no-key APIs directly in the visitor's browser:

- **Tide predictions** — [NOAA CO-OPS](https://tidesandcurrents.noaa.gov/), station 9414958
  (Bolinas, Bolinas Lagoon — nearest harmonic station to Steep Ravine).
- **Weather & swell** — [Open-Meteo](https://open-meteo.com/) forecast + marine APIs.

## Conditions logic

- **Prime** — predicted tide ≤ −1.0 ft (vents fully exposed)
- **Good** — predicted tide between −1.0 and 0 ft
- **Marginal** — predicted tide between 0 and 0.5 ft (may be partly submerged)
- Anything above 0.5 ft is treated as not viable and left off the list.

The app pulls 6-minute-resolution NOAA predictions for the next 14 days, finds every
continuous stretch at or below 0.5 ft, and reports the exact start/end clock time of
each stretch plus the moment of peak low tide — rather than guessing a fixed window
length. It cross-references the nearest hourly swell forecast for a rough surf read.

## Hosting on GitHub Pages

1. Create a new GitHub repository (or use an existing one) and add these three files
   (`index.html`, `style.css`, `script.js`) to the root — or to a `/docs` folder.
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Pick your branch (e.g. `main`) and the folder (`/root` or `/docs`), then **Save**.
5. GitHub will publish the site at `https://<your-username>.github.io/<repo-name>/`
   within a minute or two.

No build step, dependencies, or API keys are required — it's plain HTML/CSS/JS.

## Notes

- All times are shown in Pacific time regardless of the visitor's own timezone.
- Predictions are just that — predictions. Wind, pressure, and swell can shift actual
  water levels. Always check conditions in person before descending the bluff.
- If NOAA or Open-Meteo are briefly down, the relevant section shows an inline error
  and the rest of the page keeps working.
