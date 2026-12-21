#!/usr/bin/env python3
"""Load the bus timing timetable. The owner runs this; see bustime_import.py for the commands."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for stream in (sys.stdout, sys.stderr):          # route names have "→"; Windows consoles default to cp1252
    try:
        stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
import bustime_import  # noqa: E402

sys.exit(bustime_import.main())
