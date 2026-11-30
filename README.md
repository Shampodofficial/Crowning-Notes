<div align="center">

<img src="icons/icon-192.png" alt="Crowning Notes logo" width="96" height="96">

# Crowning Notes

**Handwritten notes, PDF annotation and lecture recording for iPad, Android and desktop.**<br>
হাতে লেখা নোট, PDF এ দাগানো আর লেকচার রেকর্ড: iPad, Android আর কম্পিউটারে।

[![Open the app](https://img.shields.io/badge/Open%20the%20app-shampodofficial.github.io-2563eb?style=for-the-badge)](https://shampodofficial.github.io/Crowning-Notes/)

![PWA](https://img.shields.io/badge/PWA-works%20offline-5a0fc8?style=flat-square)
![Platforms](https://img.shields.io/badge/iPad%20%7C%20Android%20%7C%20Desktop-supported-111827?style=flat-square)
![Languages](https://img.shields.io/badge/UI-Bangla%20%7C%20English-0f766e?style=flat-square)
![Hosting](https://img.shields.io/badge/hosted%20on-GitHub%20Pages-24292f?style=flat-square&logo=github)

</div>

<p align="center">
  <img src="docs/screenshots/light.png" alt="Crowning Notes library, light mode" width="49%">
  <img src="docs/screenshots/dark.png" alt="Crowning Notes library, dark mode" width="49%">
</p>

## About

Crowning Notes is a Notability-style note-taking web app built for students and teachers. It installs to the Home Screen like a normal app, works without internet, and keeps notes on the device, with optional Google Drive sync between devices. It is part of the [Crowning English](https://crowningenglish.com.bd) family of learning tools.

## Features

**Writing and drawing**
- Smooth handwriting with Apple Pencil, Baseus and other styluses; pressure-sensitive, or speed-based for styluses without pressure
- Palm-friendly "pen only" mode: the stylus writes, fingers scroll and zoom
- Highlighter that matches the height of PDF text, shape tool with straighten, ruler, lasso select, move and resize
- Custom colours saved per pen, typed text boxes, pictures from Photos, camera or Google Images

**PDF and documents**
- Import PDF, Word (.docx) and pictures from Files or Google Drive
- Export the annotated PDF, a PNG of a page, or an editable note file
- Share straight to WhatsApp, Telegram, Mail or Save to Files

**Lecture recording**
- Record a lecture while writing, then tap any stroke to hear that exact moment

**Organising**
- Folders, favourites, coloured tags, PIN lock and note tabs
- Search across note names, PDF text and typed text
- Page styles and templates: lined, grid, Cornell, to-do, two columns, music staff, weekly planner

**Sync, backup and comfort**
- Google Drive sync across iPad, phone and computer (the app only sees its own folder)
- One-tap zip backup and restore
- Dark mode, Eye Comfort mode, movable toolbar, Bangla and English interface
- Built-in mascot guide for first-time users

## Install on iPad / Android / Computer

| Device | Steps |
| --- | --- |
| **iPad / iPhone** | Open the [app link](https://shampodofficial.github.io/Crowning-Notes/) in Safari, tap **Share → Add to Home Screen**, and always open it from that icon. |
| **Android** | Open the link in Chrome, tap **⋮ → Install app** (or Add to Home screen). |
| **Computer** | Open the link in Chrome or Edge and click the install icon in the address bar. |

> **Tip:** Take a backup once a week (**Back up now → Save to Files → Google Drive**) so your notes are safe even if the app is removed.

## Privacy

Notes are stored on your own device. Nothing is uploaded unless you turn on Google Drive sync, and then only to a folder the app creates in your own Drive. See [privacy.html](privacy.html).

## Built with

Plain HTML, CSS and JavaScript as an offline-first Progressive Web App (service worker + IndexedDB), with these open-source libraries:

[PDF.js](https://mozilla.github.io/pdf.js/) · [pdf-lib](https://pdf-lib.js.org/) · [perfect-freehand](https://github.com/steveruizok/perfect-freehand) · [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) · [JSZip](https://stuk.github.io/jszip/) · [fflate](https://github.com/101arrowz/fflate) · [html2canvas](https://html2canvas.hertzen.com/)

Licence details: [`vendor/LICENSES.txt`](vendor/LICENSES.txt)

<details>
<summary><b>Project structure</b></summary>

```
index.html            App shell and screens
app.js, ui.js         Library, menus and app flow
editor.js             Note editor and tools
ink.js, paper.js      Handwriting engine and page styles
objs.js               Text, pictures and shapes on a page
io.js, pdfdoc.js      Import / export (PDF, Word, PNG, backups)
docxconv.js           Word (.docx) to pages
store.js              On-device storage
sync.js, config.js    Google Drive sync
i18n.js               Bangla and English text
look.js, tour.js      Themes and the mascot guide
sw.js                 Offline support and updates
announce.json         In-app announcement banner
mascot/, icons/       Images
vendor/               Third-party libraries
```

</details>

## সবার কাছে ঘোষণা পাঠানো (Announcements)

`announce.json` ফাইলটা বদলালে অ্যাপ খোলা সবাই লাইব্রেরির ওপরে মাস্কটসহ বার্তাটা দেখবে (ইন্টারনেট থাকলে, কয়েক ঘণ্টার মধ্যে)।

1. GitHub এ `announce.json` খুলুন, ডান দিকের পেন্সিল (Edit) চাপুন।
2. `"id"` এ নতুন কিছু লিখুন (যেমন আজকের তারিখ)। id না বদলালে যারা আগে বন্ধ করেছে তারা আবার দেখবে না।
3. `"title"` আর `"text"` এ বাংলা, `"title_en"` আর `"text_en"` এ ইংরেজি লিখুন।
4. `"pose"`: মাস্কটের ভঙ্গি, `wave`, `hello`, `book`, `think`, `thumbs`, `oops`, `yay` এর যেকোনো একটা।
5. চাইলে `"link"` এ একটা https লিংক আর `"button"` এ বোতামের লেখা।
6. ঘোষণা বন্ধ করতে `"show": false` লিখুন।
7. নিচে সবুজ "Commit changes" চাপুন।

## Author

**Shampod Bhowmick** (সম্পদ ভৌমিক)
Founder, [Crowning English With Shampod](https://crowningenglish.com.bd) · BA ESOL, Institute of Modern Languages, University of Dhaka

---

<sub>© 2026 Shampod Bhowmick. All rights reserved. Third-party libraries keep their own licences.</sub>
