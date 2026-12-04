-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('user', 'moderator', 'owner');

-- CreateEnum
CREATE TYPE "CampaignKind" AS ENUM ('direct', 'shop');

-- CreateEnum
CREATE TYPE "GiftKind" AS ENUM ('points', 'regular_tg', 'collectible');

-- CreateEnum
CREATE TYPE "TaskKind" AS ENUM ('subscribe_channel', 'invite_active_friend', 'enter_post_code', 'answer_post_question', 'returning_after_days', 'high_rating_friends');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('joined', 'subscribed', 'activated');

-- CreateEnum
CREATE TYPE "BalanceOpReason" AS ENUM ('starter_case', 'task_bonus', 'referral_milestone', 'shop_purchase', 'shop_refund', 'admin_correction', 'game_bet', 'game_payout');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('pending', 'approved', 'delivering', 'delivered', 'rejected', 'stuck');

-- CreateEnum
CREATE TYPE "RoundMode" AS ENUM ('wheel', 'mines', 'upgrade', 'arena');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "telegramId" BIGINT NOT NULL,
    "username" TEXT,
    "firstName" TEXT,
    "languageCode" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'user',
    "balance" INTEGER NOT NULL DEFAULT 0,
    "sourcePlacementId" TEXT,
    "invitedById" TEXT,
    "isSubscribed" BOOLEAN NOT NULL DEFAULT false,
    "subscribedCheckedAt" TIMESTAMP(3),
    "wasPreExistingMember" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Placement" (
    "id" TEXT NOT NULL,
    "startToken" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "donorChannel" TEXT,
    "cost" INTEGER,
    "campaignId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Placement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "CampaignKind" NOT NULL,
    "description" TEXT,
    "giftId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GiftInstance" (
    "id" TEXT NOT NULL,
    "kind" "GiftKind" NOT NULL,
    "title" TEXT NOT NULL,
    "imageUrl" TEXT,
    "total" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL,
    "priceInPoints" INTEGER,
    "perUserLimit" INTEGER NOT NULL DEFAULT 1,
    "telegramGiftId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GiftInstance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskVersion" (
    "id" TEXT NOT NULL,
    "taskKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "kind" "TaskKind" NOT NULL,
    "config" JSONB NOT NULL,
    "campaignId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "rewardPoints" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Completion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "taskVersionId" TEXT NOT NULL,
    "taskKey" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ruleSnapshot" JSONB NOT NULL,

    CONSTRAINT "Completion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "inviterId" TEXT NOT NULL,
    "inviteeId" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'joined',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "subscribedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BalanceOp" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "reason" "BalanceOpReason" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "context" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BalanceOp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Request" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "giftId" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'pending',
    "idempotencyKey" TEXT NOT NULL,
    "basis" JSONB NOT NULL,
    "assignedModeratorId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "deliveryProof" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Round" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" "RoundMode" NOT NULL,
    "seed" TEXT NOT NULL,
    "betPoints" INTEGER NOT NULL,
    "outcomeJson" JSONB NOT NULL,
    "payoutPoints" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Round_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModeratorAction" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "targetKind" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModeratorAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostCodeAttempt" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "taskVersionId" TEXT NOT NULL,
    "attemptedCode" TEXT NOT NULL,
    "success" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostCodeAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_telegramId_key" ON "User"("telegramId");

-- CreateIndex
CREATE INDEX "User_invitedById_idx" ON "User"("invitedById");

-- CreateIndex
CREATE INDEX "User_sourcePlacementId_idx" ON "User"("sourcePlacementId");

-- CreateIndex
CREATE UNIQUE INDEX "Placement_startToken_key" ON "Placement"("startToken");

-- CreateIndex
CREATE INDEX "TaskVersion_kind_isActive_idx" ON "TaskVersion"("kind", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "TaskVersion_taskKey_version_key" ON "TaskVersion"("taskKey", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Completion_idempotencyKey_key" ON "Completion"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Completion_userId_idx" ON "Completion"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Completion_userId_taskKey_key" ON "Completion"("userId", "taskKey");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_inviteeId_key" ON "Invitation"("inviteeId");

-- CreateIndex
CREATE INDEX "Invitation_inviterId_status_idx" ON "Invitation"("inviterId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BalanceOp_idempotencyKey_key" ON "BalanceOp"("idempotencyKey");

-- CreateIndex
CREATE INDEX "BalanceOp_userId_createdAt_idx" ON "BalanceOp"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Request_idempotencyKey_key" ON "Request"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Request_status_createdAt_idx" ON "Request"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Request_userId_idx" ON "Request"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Round_idempotencyKey_key" ON "Round"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Round_userId_createdAt_idx" ON "Round"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ModeratorAction_targetKind_targetId_idx" ON "ModeratorAction"("targetKind", "targetId");

-- CreateIndex
CREATE INDEX "ModeratorAction_actorId_createdAt_idx" ON "ModeratorAction"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "PostCodeAttempt_userId_createdAt_idx" ON "PostCodeAttempt"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PostCodeAttempt_taskVersionId_createdAt_idx" ON "PostCodeAttempt"("taskVersionId", "createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_sourcePlacementId_fkey" FOREIGN KEY ("sourcePlacementId") REFERENCES "Placement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Placement" ADD CONSTRAINT "Placement_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_giftId_fkey" FOREIGN KEY ("giftId") REFERENCES "GiftInstance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskVersion" ADD CONSTRAINT "TaskVersion_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Completion" ADD CONSTRAINT "Completion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Completion" ADD CONSTRAINT "Completion_taskVersionId_fkey" FOREIGN KEY ("taskVersionId") REFERENCES "TaskVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_inviteeId_fkey" FOREIGN KEY ("inviteeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BalanceOp" ADD CONSTRAINT "BalanceOp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Request" ADD CONSTRAINT "Request_giftId_fkey" FOREIGN KEY ("giftId") REFERENCES "GiftInstance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Round" ADD CONSTRAINT "Round_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModeratorAction" ADD CONSTRAINT "ModeratorAction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostCodeAttempt" ADD CONSTRAINT "PostCodeAttempt_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostCodeAttempt" ADD CONSTRAINT "PostCodeAttempt_taskVersionId_fkey" FOREIGN KEY ("taskVersionId") REFERENCES "TaskVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Hand-written invariants (not expressible in Prisma schema) ─────────────
-- Second line of defence behind lib/balance.ts: even a buggy code path cannot
-- push balance or stock below zero.
ALTER TABLE "User"
  ADD CONSTRAINT "User_balance_non_negative" CHECK ("balance" >= 0);

ALTER TABLE "GiftInstance"
  ADD CONSTRAINT "GiftInstance_total_non_negative" CHECK ("total" >= 0),
  ADD CONSTRAINT "GiftInstance_remaining_range" CHECK ("remaining" >= 0 AND "remaining" <= "total"),
  ADD CONSTRAINT "GiftInstance_perUserLimit_positive" CHECK ("perUserLimit" >= 1);

-- A user cannot be their own referrer.
ALTER TABLE "User"
  ADD CONSTRAINT "User_no_self_invite" CHECK ("invitedById" IS NULL OR "invitedById" <> "id");
ALTER TABLE "Invitation"
  ADD CONSTRAINT "Invitation_no_self_invite" CHECK ("inviterId" <> "inviteeId");

-- BalanceOp is an append-only ledger: balanceAfter must be consistent.
ALTER TABLE "BalanceOp"
  ADD CONSTRAINT "BalanceOp_balanceAfter_non_negative" CHECK ("balanceAfter" >= 0);
