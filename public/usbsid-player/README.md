# USBSID-Player web build (vendored)

Source: https://github.com/LouDnl/USBSID-Player
Release: d202612091 (pre-release snapshot, 2026-12-09), usbsid-web.tar.gz (https://github.com/LouDnl/USBSID-Player/releases/download/d202612091/usbsid-web.tar.gz)
Source commit of that tag: d0463443894358feb613a0133fe348fb8ba15f2b
Previous: v1.5.0 (3bc03d23488d4adff76b5f8793aa75513da421d5). From v1.5.0 to this snapshot only usbsid.wasm changed;
every JS file and API_WEB.md is byte-identical, wasm imports/exports unchanged.
License: GPL-2.0-or-later (LICENSE in this folder). reSIDfp: licenses/reSIDfp-COPYING.
DEViLBOX is GPL-3.0-or-later, which this license allows.

Files are copied unmodified from the release tarball. Left out: demo.html,
serial-check.html, usplayer-adapter-deepsid.js (imports usbsid-driver.js, not in the release).
Used by src/engine/deepsid/engines/USPlayerEngine.ts.
