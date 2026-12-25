-- CreateTable
CREATE TABLE "ScreenGroup" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Channel" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "timezone" TEXT,
    "themeId" TEXT,
    "layoutId" TEXT,
    "playlistId" TEXT,
    "streamSourceId" TEXT,
    "volume" INTEGER NOT NULL DEFAULT 80,
    "muted" BOOLEAN NOT NULL DEFAULT true,
    "tickerEnabled" BOOLEAN NOT NULL DEFAULT true,
    "settingsJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Channel_layoutId_fkey" FOREIGN KEY ("layoutId") REFERENCES "Layout" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Channel_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "Playlist" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Channel_streamSourceId_fkey" FOREIGN KEY ("streamSourceId") REFERENCES "StreamSource" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "durationMs" INTEGER,
    "storageKey" TEXT NOT NULL,
    "thumbnailKey" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ready',
    "folder" TEXT,
    "tagsJson" TEXT NOT NULL DEFAULT '[]',
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Playlist" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "loopMode" TEXT NOT NULL DEFAULT 'loop',
    "shuffle" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PlaylistItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "playlistId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mediaAssetId" TEXT,
    "streamSourceId" TEXT,
    "widgetType" TEXT,
    "configJson" TEXT NOT NULL DEFAULT '{}',
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 10000,
    "transition" TEXT NOT NULL DEFAULT 'fade',
    "fit" TEXT NOT NULL DEFAULT 'cover',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "validFrom" DATETIME,
    "validUntil" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PlaylistItem_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "Playlist" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PlaylistItem_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PlaylistItem_streamSourceId_fkey" FOREIGN KEY ("streamSourceId") REFERENCES "StreamSource" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Layout" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "aspectRatio" TEXT NOT NULL DEFAULT '16:9',
    "canvasWidth" INTEGER NOT NULL DEFAULT 1920,
    "canvasHeight" INTEGER NOT NULL DEFAULT 1080,
    "background" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LayoutZone" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "layoutId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "x" REAL NOT NULL,
    "y" REAL NOT NULL,
    "width" REAL NOT NULL,
    "height" REAL NOT NULL,
    "zIndex" INTEGER NOT NULL DEFAULT 0,
    "widgetType" TEXT NOT NULL,
    "configJson" TEXT NOT NULL DEFAULT '{}',
    "fit" TEXT NOT NULL DEFAULT 'cover',
    "opacity" REAL NOT NULL DEFAULT 1,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "LayoutZone_layoutId_fkey" FOREIGN KEY ("layoutId") REFERENCES "Layout" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ScheduleRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "targetType" TEXT NOT NULL DEFAULT 'all',
    "screenId" TEXT,
    "groupId" TEXT,
    "channelId" TEXT,
    "weekdays" TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6',
    "startDate" DATETIME,
    "endDate" DATETIME,
    "startTime" TEXT,
    "endTime" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Havana',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "kind" TEXT NOT NULL DEFAULT 'content',
    "playlistId" TEXT,
    "layoutId" TEXT,
    "themeId" TEXT,
    "message" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ScheduleRule_screenId_fkey" FOREIGN KEY ("screenId") REFERENCES "Screen" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScheduleRule_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ScreenGroup" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScheduleRule_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScheduleRule_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "Playlist" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StreamSource" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'rtmp_local',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "app" TEXT NOT NULL DEFAULT 'live',
    "streamKey" TEXT,
    "keyPrefix" TEXT,
    "hlsUrl" TEXT,
    "fileMediaId" TEXT,
    "fallbackType" TEXT NOT NULL DEFAULT 'message',
    "fallbackMessage" TEXT,
    "fallbackImageUrl" TEXT,
    "fallbackVideoUrl" TEXT,
    "reconnectPolicy" TEXT NOT NULL DEFAULT 'exponential',
    "maxReconnectMs" INTEGER NOT NULL DEFAULT 30000,
    "lastPublishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StreamSource_fileMediaId_fkey" FOREIGN KEY ("fileMediaId") REFERENCES "MediaAsset" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Publication" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "screenId" TEXT,
    "channelId" TEXT,
    "version" INTEGER NOT NULL,
    "payloadJson" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Publication_screenId_fkey" FOREIGN KEY ("screenId") REFERENCES "Screen" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Publication_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EmergencyMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "scopeType" TEXT NOT NULL DEFAULT 'all',
    "scopeId" TEXT,
    "message" TEXT NOT NULL,
    "mediaAssetId" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "startsAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmergencyMessage_mediaAssetId_fkey" FOREIGN KEY ("mediaAssetId") REFERENCES "MediaAsset" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Screen" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "tokenHash" TEXT,
    "lastSeenAt" DATETIME,
    "metadata" TEXT,
    "audioDeviceId" TEXT,
    "groupId" TEXT,
    "channelId" TEXT,
    "orientation" TEXT NOT NULL DEFAULT 'landscape',
    "resolution" TEXT,
    "playerVersion" TEXT,
    "themeId" TEXT,
    "layoutId" TEXT,
    "playlistId" TEXT,
    "streamSourceId" TEXT,
    "volume" INTEGER,
    "muted" BOOLEAN,
    "overridesJson" TEXT,
    "pairedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Screen_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ScreenGroup" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Screen_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Screen_layoutId_fkey" FOREIGN KEY ("layoutId") REFERENCES "Layout" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Screen_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "Playlist" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Screen_streamSourceId_fkey" FOREIGN KEY ("streamSourceId") REFERENCES "StreamSource" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Screen" ("active", "audioDeviceId", "code", "createdAt", "id", "lastSeenAt", "location", "metadata", "name", "notes", "tokenHash", "updatedAt") SELECT "active", "audioDeviceId", "code", "createdAt", "id", "lastSeenAt", "location", "metadata", "name", "notes", "tokenHash", "updatedAt" FROM "Screen";
DROP TABLE "Screen";
ALTER TABLE "new_Screen" RENAME TO "Screen";
CREATE UNIQUE INDEX "Screen_code_key" ON "Screen"("code");
CREATE INDEX "Screen_channelId_idx" ON "Screen"("channelId");
CREATE INDEX "Screen_groupId_idx" ON "Screen"("groupId");
CREATE INDEX "Screen_active_idx" ON "Screen"("active");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "ScreenGroup_name_key" ON "ScreenGroup"("name");

-- CreateIndex
CREATE INDEX "ScreenGroup_order_idx" ON "ScreenGroup"("order");

-- CreateIndex
CREATE UNIQUE INDEX "Channel_slug_key" ON "Channel"("slug");

-- CreateIndex
CREATE INDEX "Channel_active_idx" ON "Channel"("active");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_sha256_key" ON "MediaAsset"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_storageKey_key" ON "MediaAsset"("storageKey");

-- CreateIndex
CREATE INDEX "MediaAsset_kind_createdAt_idx" ON "MediaAsset"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "MediaAsset_status_idx" ON "MediaAsset"("status");

-- CreateIndex
CREATE INDEX "MediaAsset_folder_idx" ON "MediaAsset"("folder");

-- CreateIndex
CREATE INDEX "Playlist_active_idx" ON "Playlist"("active");

-- CreateIndex
CREATE INDEX "PlaylistItem_playlistId_orderIndex_idx" ON "PlaylistItem"("playlistId", "orderIndex");

-- CreateIndex
CREATE INDEX "PlaylistItem_mediaAssetId_idx" ON "PlaylistItem"("mediaAssetId");

-- CreateIndex
CREATE INDEX "Layout_status_idx" ON "Layout"("status");

-- CreateIndex
CREATE INDEX "LayoutZone_layoutId_zIndex_idx" ON "LayoutZone"("layoutId", "zIndex");

-- CreateIndex
CREATE INDEX "ScheduleRule_enabled_priority_idx" ON "ScheduleRule"("enabled", "priority");

-- CreateIndex
CREATE INDEX "ScheduleRule_targetType_idx" ON "ScheduleRule"("targetType");

-- CreateIndex
CREATE INDEX "StreamSource_active_idx" ON "StreamSource"("active");

-- CreateIndex
CREATE INDEX "Publication_screenId_createdAt_idx" ON "Publication"("screenId", "createdAt");

-- CreateIndex
CREATE INDEX "Publication_channelId_createdAt_idx" ON "Publication"("channelId", "createdAt");

-- CreateIndex
CREATE INDEX "EmergencyMessage_active_expiresAt_idx" ON "EmergencyMessage"("active", "expiresAt");

-- ---------------------------------------------------------------------------
-- MIGRACIÓN DE DATOS (no destructiva)
-- Crea el canal "Default" y asigna a él TODAS las pantallas existentes para
-- que conserven su contenido y su tema actual (themeId NULL = heredar el tema
-- global activo, exactamente el comportamiento previo a la multipantalla).
-- Idempotente: repetirla no duplica filas ni reasigna overrides.
-- ---------------------------------------------------------------------------
INSERT INTO "Channel" ("id", "slug", "name", "description", "active", "volume", "muted", "tickerEnabled", "createdAt", "updatedAt")
SELECT 'channel-default', 'default', 'Default',
       'Canal inicial creado por la migración: conserva el contenido y tema globales existentes',
       1, 80, 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "Channel" WHERE "slug" = 'default');

UPDATE "Screen"
SET "channelId" = (SELECT "id" FROM "Channel" WHERE "slug" = 'default')
WHERE "channelId" IS NULL;
