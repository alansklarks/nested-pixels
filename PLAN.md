Pixel Canvas 🎨

A real-time multiplayer pixel art game inspired by Reddit's r/Place. Users share a single canvas where everyone can place pixels, collaborate, and compete to create artwork.

Tech Stack
Backend: NestJS, TypeScript
Database: PostgreSQL, Prisma
Real-time: Socket.IO
Caching: Redis
Background Jobs: BullMQ
Frontend: React, HTML Canvas API
Infrastructure: Docker
MVP Scope

The goal of the MVP is to deliver a functional multiplayer canvas where multiple users can draw on the same canvas in real time.

Must Have
User registration and login (JWT).
Shared 1000x1000 pixel canvas.
Fixed 16-color palette.
Place one pixel every 30 seconds.
Real-time pixel synchronization using WebSockets.
Persistent canvas state using PostgreSQL.
Online player count.
Basic pixel placement validation.
Basic canvas loading and rendering.
MVP Rules
Every user can place one pixel.
After placing a pixel, a 30-second cooldown begins.
Users cannot place pixels outside canvas boundaries.
Only authenticated users can place pixels.
Users can overwrite pixels placed by other users.
The latest successful placement determines the pixel's color.
Anyone can view the canvas.
Out of Scope for MVP

These features will be considered after the initial release:

Teams and factions.
Leaderboards and achievements.
Pixel placement history and canvas replay.
Daily challenges and competitions.
Multiple canvases.
Advanced analytics.
Admin dashboard.
Complex anti-cheat systems.
Backend Modules
Auth: Authentication and authorization.
Users: User profiles.
Canvas: Canvas state and WebSocket gateway.
Pixels: Pixel placement and persistence.
Cooldown: Pixel placement restrictions.
Presence: Online user tracking.
Development Roadmap
Phase 1 — Foundation
Initialize NestJS and Prisma.
Configure PostgreSQL.
Implement authentication.
Design database schema.
Implement pixel placement and cooldown.
Phase 2 — Multiplayer
Implement WebSocket gateway.
Broadcast pixel updates.
Synchronize canvas state.
Track online users.
Phase 3 — MVP Frontend
Create interactive canvas.
Implement zooming and panning.
Add color selection.
Connect WebSockets.
Display cooldown timer.
Show online player count.
Phase 4 — Performance
Integrate Redis.
Implement canvas chunking.
Add distributed WebSocket communication.
Handle concurrent pixel placement.
Introduce rate limiting.
Phase 5 — Future Features
User statistics and leaderboards.
Pixel history and canvas replay.
Teams and competitions.
Daily challenges.
Achievements.
Phase 6 — Production
Docker deployment.
Background processing.
Monitoring and logging.
Load testing.
Production optimization.
Initial Game Configuration
Setting	Value
Canvas size	1000 × 1000
Chunk size	50 × 50 (future optimization)
Color palette	16 colors
Pixel cooldown	30 seconds
Maximum stored pixels	1
Authentication	JWT
Main Engineering Challenges
Real-time communication.
Concurrent pixel placement.
Distributed state synchronization.
Efficient canvas rendering.
Redis caching and scaling.
Reliable persistence and recovery.
MVP Success Criteria

The MVP is considered complete when:

Users can register and authenticate.
Multiple users can open the same canvas.
Users can place pixels using the color palette.
Pixel updates appear instantly for other connected users.
Pixel placements persist after server restarts.
Cooldown restrictions work correctly.
Simultaneous pixel placements don't corrupt canvas state.
Users can reconnect and receive the latest canvas state.