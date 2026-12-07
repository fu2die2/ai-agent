-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "notionAccessTokenEnc" TEXT,
    "notionWorkspaceId" TEXT NOT NULL DEFAULT '',
    "notionWorkspaceName" TEXT NOT NULL DEFAULT '',
    "learningDatabaseId" TEXT NOT NULL DEFAULT '',
    "lineUserId" TEXT NOT NULL DEFAULT '',
    "stripeCustomerId" TEXT,
    "stripeSubscriptionId" TEXT,
    "subscriptionStatus" TEXT NOT NULL DEFAULT 'inactive',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
CREATE UNIQUE INDEX "users_stripeCustomerId_key" ON "users"("stripeCustomerId");

-- CreateTable
CREATE TABLE "rag_sources" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "notionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rag_sources_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rag_sources_userId_kind_notionId_key" ON "rag_sources"("userId", "kind", "notionId");
CREATE INDEX "rag_sources_userId_idx" ON "rag_sources"("userId");

ALTER TABLE "rag_sources" ADD CONSTRAINT "rag_sources_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "chat_sessions" ADD COLUMN "userId" TEXT NOT NULL DEFAULT 'operator';
CREATE INDEX "chat_sessions_userId_updatedAt_idx" ON "chat_sessions"("userId", "updatedAt");

ALTER TABLE "memos" ADD COLUMN "userId" TEXT NOT NULL DEFAULT 'operator';
CREATE INDEX "memos_userId_idx" ON "memos"("userId");

ALTER TABLE "knowledge_chunks" ADD COLUMN "userId" TEXT NOT NULL DEFAULT 'operator';
CREATE INDEX "knowledge_chunks_userId_idx" ON "knowledge_chunks"("userId");
