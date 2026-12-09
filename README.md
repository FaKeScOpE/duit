# Duit: your personal money tracker

A money app for your iPhone. You don't need the App Store or an Apple developer account. It runs as a web app that you add to your Home Screen. After that it opens full screen like a normal app and works offline.

**Your money data never leaves your phone.** The website only holds the app's code. Every entry is saved inside the app on your iPhone.

## What it does

- **Money in, money out, transfers** across Cash, Touch 'n Go, Public Bank, Maybank, UOB Credit Card, Shopee PayLater and Atome Card. You can add, rename or hide accounts any time.
- **How you paid**: Card, Transfer, DuitNow QR, FPX, Auto-debit or Online. This lets you tell Public Bank card payments apart from transfers.
- **Pay later instalments**: buy on Shopee PayLater or Atome, choose 1, 2, 3, 6 or 12 months, and add any fee. The app builds the schedule and shows what's due next. Your payments clear the oldest instalment first.
- **Cards your way**: each card or pay later account shows what you owe, the limit left to spend (Atome), or what you used this month (UOB). Paying one from another updates both.
- **Bills and salary** that repeat, with quick picks for mobile plan, internet, insurance, road tax, TNB, loans and more. You get a reminder on Home and record each one with one tap, or let it record itself.
- **Budgets**, overall and per category. A marker shows whether you're spending faster than the month is passing.
- **Month starts on payday** if you like. For example, if you're paid on the 25th, set your month to start on the 25th.
- **Savings goals** with a target date, a monthly plan and where the money is kept (e.g. your wife's account). Link a monthly transfer and every payment counts towards the goal as saved, not spent.
- **Receipt photos** on any entry, shrunk to save space and included in backups.
- **Tax relief**: tag spending (books, gadgets, medical, insurance) and see yearly totals against LHDN's usual limits, with a note of any entry missing a receipt.
- **Reminders** for dates that aren't payments: passport expiry, road tax, car insurance, warranties, car service, e-Filing.
- **Alerts in the Calendar app**: export reminders, bills and card due days so your iPhone alerts you on time.
- **Debts with friends and family**: who owes whom, plus repayments.
- **Reports**: spending by category, account and payment method; 6 months of money in vs out; net worth over time.
- **PIN lock**, **backup and restore**, and **CSV export** for Excel or Google Sheets.
- **Light and dark mode** follow your phone's setting.

## Put it on your iPhone (one time, about 10 minutes)

The app has to be served over `https` before your iPhone can install it. GitHub Pages does this for free.

1. **Make a free GitHub account** at github.com, if you don't have one.
2. **Create a repository**: click **+**, then **New repository**. Name it `duit` and set it to **Public** (free Pages needs that). Only the app's code is public; your money data is never uploaded. Click **Create repository**.
3. **Upload the files**: click **uploading an existing file** and drag in everything from this folder: `index.html`, `manifest.webmanifest`, `sw.js`, and the `css`, `js` and `icons` folders. You can leave out `tests`, `tools`, `package.json` and this README. Click **Commit changes**.
4. **Turn on Pages**: go to **Settings**, then **Pages**. Under **Branch** choose `main` and `/ (root)`, then **Save**. After a minute your link appears, something like `https://yourname.github.io/duit/`.
5. **On your iPhone**, open that link in **Safari** (it must be Safari). Tap **Share** (the square with the arrow), then **Add to Home Screen**, then **Add**.
6. Open **Duit** from your Home Screen. Tap **Set balances** and enter what's in each account today and what you owe on each card.

> Use it from the Home Screen icon, not from a Safari tab. iPhone keeps the Home Screen app's data separate from Safari's, so entries made in a Safari tab won't show up in the app.

## Keep your data safe

- Go to **Settings, then Back up now** every few weeks, and save the file to Files or iCloud Drive. The app reminds you after 30 days.
- Before changing phones: back up, install the app on the new phone, then use **Settings, then Restore**.
- Deleting the Home Screen app deletes its data. Make a backup first.

## Day-to-day use

| You did this | Record it as |
| --- | --- |
| Paid for food with TNG | **Money out**, Food & drinks, from Touch 'n Go, How: DuitNow QR |
| Paid with your Maybank debit card | **Money out**, from Maybank, How: Card |
| Bought something on Shopee PayLater | **Money out**, from Shopee PayLater, then choose the months |
| Paid your Shopee PayLater or Atome bill | **Transfer** from your bank *to* Shopee PayLater or Atome (or tap **Pay** in Plan) |
| Paid your UOB card bill | **Transfer** from your bank to UOB Credit Card |
| Reloaded TNG | **Transfer** from your bank to Touch 'n Go |
| Got paid | **Money in**, Salary, into your bank |

Transfers don't count as spending, so card and pay later payments are never counted twice.

## Updating the app later

This folder is linked to the GitHub repository. To publish a change, run:

```
tools/publish.sh "feat: what changed"
```

It runs the tests (and stops if any fail), stamps a new `VERSION` in `sw.js`, commits and pushes. GitHub Pages updates within a minute or two. The next time you open Duit with internet, it loads the new version; if it was already open, it shows "A new version is ready", so tap **Reload**.

## For developers

- Plain HTML, CSS and JavaScript modules, with no build step and no dependencies.
- Run the logic tests: `node --test tests/`
- Preview on a computer: `python -m http.server 8080`, then open http://localhost:8080
- Regenerate the icons: `node tools/make-icons.js`
