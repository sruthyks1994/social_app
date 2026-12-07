# Play Console — Data safety form (answers)

Use these answers when completing **App content → Data safety**.

## Overview

- **Does your app collect or share user data?** Yes  
- **All user data encrypted in transit?** Yes (TLS)  
- **Do you provide a way for users to request deletion?** Yes (in-app account delete + export)  
- **Committed to Play Families Policy?** No (18+ only)  
- **Independent security review?** No (optional later)

## Data types collected

| Data type | Collected | Shared | Ephemeral | Required | Purpose |
|---|---|---|---|---|---|
| Phone number | Yes | Yes (OTP provider) | No | Yes (account) | Account management, App functionality |
| Name | Yes | No | No | Yes | App functionality |
| User IDs | Yes | No | No | Yes | App functionality |
| Other user info (bio, interests, birth year) | Yes | No* | No | Birth year required for 18+; bio/interests optional | App functionality |
| Approximate location | Yes | No | No | Optional (map / nearby) | App functionality |
| Precise location | No (snapped before store; not shown as precise) | No | — | — | — |
| Photos (profile) | Optional future | No | No | Optional | App functionality |
| Messages | Yes | No | No | Yes if using chat | App functionality |
| App interactions | Yes (limited) | No | No | Yes | Analytics / App functionality |
| Crash logs / diagnostics | Yes | Yes (crash tool if enabled) | No | Yes | App functionality |
| Device IDs / push tokens | Yes | Yes (FCM/Expo) | No | Yes for push | App functionality |

\*Public profile fields (name, bio, interests, badges) are visible to other users inside the app — declare as **shared with other users** if Console asks for “shared”.

## Data handling notes for reviewers

- Phone numbers are encrypted at rest; public profiles never include phone or birth date  
- KYC documents are processed by licensed partners; Gather stores verdict + reference only  
- Location on the map is approximate (~500 m grid)  
- Reports are confidential  

## Privacy policy URL

Host `store/play/legal/privacy-policy.md` at HTTPS, e.g. `https://gather.app/privacy`
