import {
  appendLogEntry,
  getAutoWarmerConfig,
  getExecutionMode,
  getFollowUpRule,
  getKillSwitch,
  getSchedule,
  listAccounts,
  listLeads,
  listScheduledPosts,
  listTasks,
  listThreads,
  listWarmingPlans,
  markThreadOutbound,
  setSetting,
  updateScheduledPostStatus,
  upsertLeads,
  upsertTask,
} from './db';
import {
  executeWarmingPlanStep,
  inviteSingleLeadToGroup,
  joinOrLeaveTelegramChat,
  runRealMeshChat,
  runRealWarmChannelAction,
  sendBotReplyMessage,
  sendBotRichPost,
  sendRealDirectMessage,
} from './telegramService';
import {
  getModeDelayRange,
  isWithinWorkSchedule,
  resolveSpintax,
  selectNextWorkerAccount,
  shouldSendMultiStepFollowUp,
} from '../src/engine/omniLogic';
import { isWarmingPlanDueForDay } from '../src/engine/warmingAndScraperLogic';

export interface CampaignTaskConfig {
  kind: 'group_add' | 'dm_outreach';
  targetGroup?: string;
  spintaxTemplate?: string;
  forwardFromChannel?: string;
  forwardMsgId?: number;
  autoJoinTarget?: boolean;
  targetJoinedByAccountIds?: string[];
  leadIds: string[];
  cursorIndex: number;
  workerIndex: number;
  nextRunAt: number;
  minTrustThreshold: number;
  addedCount?: number;
  privacyFallbackCount?: number;
}

export interface BackgroundHooks {
  generateWarmerDialogue?: () => Promise<{ line1: string; line2: string }>;
}

let runnerTimer: ReturnType<typeof setInterval> | null = null;
let tickLocked = false;
let hooks: BackgroundHooks = {};

export function setBackgroundHooks(nextHooks: BackgroundHooks): void {
  hooks = nextHooks;
}

export async function processCampaignTick(): Promise<void> {
  if (tickLocked) return;
  tickLocked = true;
  try {
    const tasks = listTasks(true);
    const killSwitch = getKillSwitch();
    const inWorkHours = isWithinWorkSchedule(getSchedule());
    const now = Date.now();

    for (const task of tasks) {
      if (!task.configJson) continue;

      let cfg: CampaignTaskConfig;
      try {
        cfg = JSON.parse(task.configJson) as CampaignTaskConfig;
      } catch {
        continue;
      }

      if (killSwitch && task.status === 'running') {
        upsertTask({
          ...task,
          status: 'suspended',
          lastEvent: 'متوقفة بسبب الإيقاف الطارئ العام',
        });
        continue;
      }

      if (!inWorkHours && task.status === 'running') {
        upsertTask({
          ...task,
          status: 'scheduled_sleep',
          lastEvent: 'سبات تلقائي خارج ساعات العمل المجدولة',
        });
        continue;
      }

      if (inWorkHours && !killSwitch && task.status === 'scheduled_sleep') {
        upsertTask({
          ...task,
          status: 'running',
          lastEvent: 'استئناف تلقائي ضمن ساعات العمل',
        });
        continue;
      }

      if (task.status !== 'running') continue;
      if (now < (cfg.nextRunAt || 0)) continue;

      const allLeads = listLeads();
      const leadMap = new Map(allLeads.map((l) => [l.id, l]));

      while (cfg.cursorIndex < cfg.leadIds.length && !leadMap.has(cfg.leadIds[cfg.cursorIndex])) {
        cfg.cursorIndex += 1;
      }

      if (cfg.cursorIndex >= cfg.leadIds.length) {
        upsertTask({
          ...task,
          status: 'completed',
          progress: task.total,
          lastEvent: `اكتملت الحملة (${cfg.addedCount ?? task.progress} منجز، ${cfg.privacyFallbackCount ?? 0} محوّل لـ DM)`,
          configJson: JSON.stringify(cfg),
        });
        appendLogEntry('System', task.activeAccountPhone || 'CAMPAIGN', `اكتمال المهمة: ${task.title}`, 'success');
        continue;
      }

      const targetLead = leadMap.get(cfg.leadIds[cfg.cursorIndex])!;
      const connectedWorkers = listAccounts(false).filter((a) => a.hasConnectedSession);
      const { account: worker, nextIndex } = selectNextWorkerAccount(
        connectedWorkers,
        task.algorithm || 'weighted-health',
        cfg.workerIndex || 0,
        cfg.minTrustThreshold ?? 65
      );

      if (!worker) {
        upsertTask({
          ...task,
          status: 'paused',
          lastEvent: 'توقف مؤقت: لا توجد حسابات متصلة مؤهلة (تحقق من Trust Score والبروكسي والحد اليومي)',
          configJson: JSON.stringify(cfg),
        });
        appendLogEntry('DailyCap', 'ALL', `إيقاف مؤقت للحملة "${task.title}" لعدم توفر عامل مؤهل`, 'warning');
        continue;
      }

      const delayRange = getModeDelayRange(getExecutionMode());
      const jitterMs = Math.floor(Math.random() * Math.max(1000, (delayRange.maxSec - delayRange.minSec) * 400));
      const cooldownMs = delayRange.minSec * 1000 + jitterMs;

      try {
        if (cfg.kind === 'group_add') {
          if (!cfg.targetGroup) {
            upsertTask({
              ...task,
              status: 'paused',
              lastEvent: 'معرف المجموعة الهدف غير محدد',
            });
            continue;
          }

          if (cfg.autoJoinTarget) {
            const joinedSet = new Set(cfg.targetJoinedByAccountIds ?? []);
            if (!joinedSet.has(worker.id)) {
              try {
                await joinOrLeaveTelegramChat({
                  accountId: worker.id,
                  targetGroup: cfg.targetGroup,
                  action: 'join',
                });
              } catch {
                // Non-fatal if already member or private invite already accepted
              }
              joinedSet.add(worker.id);
              cfg.targetJoinedByAccountIds = Array.from(joinedSet);
            }
          }

          const result = await inviteSingleLeadToGroup({
            accountId: worker.id,
            targetGroup: cfg.targetGroup,
            lead: targetLead,
          });
          cfg.cursorIndex += 1;
          cfg.workerIndex = nextIndex;
          cfg.nextRunAt = Date.now() + cooldownMs;
          if (result.status === 'added') cfg.addedCount = (cfg.addedCount ?? 0) + 1;
          else cfg.privacyFallbackCount = (cfg.privacyFallbackCount ?? 0) + 1;

          const doneCount = Math.min(task.total, cfg.cursorIndex);
          const isFinished = cfg.cursorIndex >= cfg.leadIds.length;
          upsertTask({
            ...task,
            status: isFinished ? 'completed' : 'running',
            progress: doneCount,
            activeAccountPhone: worker.phone,
            lastEvent: `${targetLead.displayName}: ${result.message} (${worker.phone})`,
            configJson: JSON.stringify(cfg),
          });
        } else {
          const peer = targetLead.username || targetLead.userId;
          const text = resolveSpintax(
            cfg.spintaxTemplate || '{مرحباً|أهلاً بك} {الاسم}',
            { الاسم: targetLead.displayName },
            cfg.cursorIndex
          );
          await sendRealDirectMessage({
            accountId: worker.id,
            peer,
            text,
            leadDisplayName: targetLead.displayName,
            forwardFromChannel: cfg.forwardFromChannel,
            forwardMsgId: cfg.forwardMsgId,
          });
          if (targetLead.inDmFallbackQueue) {
            upsertLeads([{ ...targetLead, inDmFallbackQueue: false }]);
          }
          cfg.cursorIndex += 1;
          cfg.workerIndex = nextIndex;
          cfg.nextRunAt = Date.now() + cooldownMs;
          cfg.addedCount = (cfg.addedCount ?? 0) + 1;

          const doneCount = Math.min(task.total, cfg.cursorIndex);
          const isFinished = cfg.cursorIndex >= cfg.leadIds.length;
          upsertTask({
            ...task,
            status: isFinished ? 'completed' : 'running',
            progress: doneCount,
            activeAccountPhone: worker.phone,
            lastEvent: `أُرسلت رسالة DM إلى ${targetLead.displayName} عبر ${worker.phone}`,
            configJson: JSON.stringify(cfg),
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر تنفيذ الخطوة';
        cfg.workerIndex = nextIndex;
        if (
          msg.includes('USERNAME_INVALID') ||
          msg.includes('USER_ID_INVALID') ||
          msg.includes('PEER_ID_INVALID') ||
          msg.includes('USER_NOT_PARTICIPANT') ||
          msg.includes('لا يمتلك معرفاً')
        ) {
          cfg.cursorIndex += 1;
        }
        cfg.nextRunAt = Date.now() + cooldownMs;
        upsertTask({
          ...task,
          activeAccountPhone: worker.phone,
          progress: Math.min(task.total, cfg.cursorIndex),
          lastEvent: `تنبيه (${worker.phone}): ${msg.slice(0, 120)}`,
          configJson: JSON.stringify(cfg),
        });
      }
    }

    // Multi-step Automatic Follow-Up Sequence Execution (Module 7.2)
    if (!killSwitch && inWorkHours) {
      const rule = getFollowUpRule();
      if (rule.enabled) {
        const threads = listThreads();
        for (const t of threads) {
          const check = shouldSendMultiStepFollowUp(t, rule, now);
          if (!check.due || !t.accountId || !t.peerId) continue;

          const text = resolveSpintax(check.message, { الاسم: t.leadName }, now % 13);
          try {
            if (t.accountId.startsWith('bot-')) {
              await sendBotReplyMessage(
                t.accountId,
                t.peerId,
                text,
                t.id,
                check.isFinalStep,
                check.nextStepIndex
              );
            } else {
              await sendRealDirectMessage({
                accountId: t.accountId,
                peer: t.peerId,
                text,
                threadId: t.id,
                markFollowUpSent: check.isFinalStep,
                followUpStep: check.nextStepIndex,
              });
            }
            appendLogEntry(
              'System',
              t.accountPhone,
              `إرسال المتابعة التلقائية (الخطوة ${check.nextStepIndex}) إلى ${t.leadName}`,
              'success'
            );
          } catch (err) {
            markThreadOutbound(t.id, new Date().toISOString(), check.isFinalStep, check.nextStepIndex);
            appendLogEntry(
              'System',
              t.accountPhone,
              `تعذر إرسال المتابعة إلى ${t.leadName}: ${err instanceof Error ? err.message : 'خطأ'}`,
              'warning'
            );
          }
          break; // 1 follow-up per tick to keep rate-limits safe
        }
      }
    }

    // Scheduled Bot Rich Posts Execution (Module 8.1)
    if (!killSwitch) {
      const duePosts = listScheduledPosts()
        .filter((p) => {
          if (p.status !== 'pending') return false;
          const ts = Date.parse(p.scheduleAtIso);
          return Number.isFinite(ts) && ts <= now;
        })
        .slice(0, 2);

      for (const post of duePosts) {
        try {
          await sendBotRichPost({
            botId: post.botId,
            chatId: post.chatId,
            text: post.text,
            mediaUrl: post.mediaUrl,
            buttonText: post.buttonText,
            buttonUrl: post.buttonUrl,
          });
          updateScheduledPostStatus(post.id, 'sent');
        } catch (err) {
          updateScheduledPostStatus(post.id, 'failed', err instanceof Error ? err.message : 'فشل النشر المجدول');
        }
      }
    }

    // Background Auto-Warmer Scheduler (Module 3.1 / 3.2)
    if (!killSwitch && inWorkHours) {
      const warmerCfg = getAutoWarmerConfig();
      const lastRunMs = warmerCfg.lastRunIso ? Date.parse(warmerCfg.lastRunIso) : 0;
      const intervalMs = Math.max(5, warmerCfg.intervalMinutes) * 60 * 1000;

      if (warmerCfg.enabled && (!lastRunMs || now - lastRunMs >= intervalMs)) {
        setSetting('autoWarmerConfig', {
          ...warmerCfg,
          lastRunIso: new Date(now).toISOString(),
        });

        const warmCandidates = listAccounts(false)
          .filter((a) => a.hasConnectedSession && (a.state === 'Active' || a.state === 'Warming'))
          .sort((a, b) => a.warmingHours - b.warmingHours);

        if (warmCandidates.length > 0 && warmerCfg.channels.length > 0) {
          const acc = warmCandidates[0];
          try {
            await runRealWarmChannelAction({
              accountId: acc.id,
              channels: warmerCfg.channels,
              reactEmoji: warmerCfg.reactEmoji || undefined,
            });
          } catch (err) {
            appendLogEntry(
              'System',
              acc.phone,
              `تعذر جولة التسخين المجدولة: ${err instanceof Error ? err.message : 'خطأ'}`,
              'warning'
            );
          }

          if (warmerCfg.enableP2pAiChat && warmCandidates.length >= 2) {
            const partner = warmCandidates[1];
            try {
              const pair = hooks.generateWarmerDialogue
                ? await hooks.generateWarmerDialogue()
                : {
                    line1: 'السلام عليكم، كيف الأمور اليوم؟',
                    line2: 'وعليكم السلام، كل شيء ممتاز ولله الحمد!',
                  };
              await runRealMeshChat({
                fromAccountId: acc.id,
                toAccountId: partner.id,
                message: pair.line1,
                twoWayReplyText: pair.line2,
              });
            } catch {
              // ignore non-fatal mesh chat glitch
            }
          }
        }
      }

      // Gradual Warming Plans daily progression (DB-21)
      const duePlan = listWarmingPlans().find((p) => !p.isCompleted && isWarmingPlanDueForDay(p.lastExecutedAt, now));
      if (duePlan) {
        const planAccount = listAccounts(false).find((a) => a.id === duePlan.accountId);
        if (planAccount?.hasConnectedSession && (planAccount.state === 'Active' || planAccount.state === 'Warming')) {
          try {
            await executeWarmingPlanStep(duePlan.accountId, false);
          } catch (err) {
            appendLogEntry(
              'System',
              planAccount.phone,
              `تعذر تنفيذ خطوة خطة التسخين (${duePlan.planType}): ${err instanceof Error ? err.message : 'خطأ'}`,
              'warning'
            );
          }
        }
      }
    }
  } finally {
    tickLocked = false;
  }
}

export function startCampaignRunner(): void {
  if (runnerTimer) return;
  runnerTimer = setInterval(() => {
    void processCampaignTick();
  }, 2000);
}

export function triggerImmediateCampaignTick(): void {
  void processCampaignTick();
}
