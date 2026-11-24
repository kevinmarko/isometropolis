#!/bin/bash
cd "$(dirname "$0")"
echo "Starting Isometropolis on http://localhost:5189/ ..."
(sleep 1.5 && open "http://localhost:5189/") &
npm run dev
