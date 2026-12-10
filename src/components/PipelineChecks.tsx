import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  CircleCheck,
  CircleX,
  Clock3,
  ExternalLink,
  Loader2,
  MinusCircle,
  RotateCw,
} from 'lucide-react';
import type { DashboardPR } from '../types/dashboard';
import { usePipeline } from '../hooks/usePipeline';
import {
  useRerunJob,
  useRerunWorkflowRun,
} from '../hooks/useRerunPipeline';
import {
  pipelineDuration,
  summarizeJobs,
  type PipelineJob,
  type PipelineRun,
  type PipelineStep,
} from '../lib/pipeline';
import {
  formatRerunError,
  hasFailedJobs,
  isFailedRun,
  type RerunMode,
} from '../lib/rerun';
import { useUIStore } from '../store';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { CIStatusChip } from './primitives';

function status(item: Pick<PipelineStep, 'status' | 'conclusion'>) {
  if (item.status === 'completed') {
    if (item.conclusion === 'success')
      return { label: 'Passed', color: 'var(--ok)', Icon: CircleCheck };
    if (['skipped', 'neutral', 'cancelled'].includes(item.conclusion ?? ''))
      return {
        label: item.conclusion!,
        color: 'var(--fg-2)',
        Icon: MinusCircle,
      };
    return {
      label: item.conclusion ?? 'Completed',
      color: 'var(--err)',
      Icon: CircleX,
    };
  }
  return item.status === 'in_progress'
    ? { label: 'Running', color: 'var(--warn)', Icon: Loader2 }
    : {
        label: item.status === 'waiting' ? 'Waiting' : 'Queued',
        color: 'var(--fg-2)',
        Icon: Clock3,
      };
}
function StatusIcon({
  item,
}: {
  item: Pick<PipelineStep, 'status' | 'conclusion'>;
}) {
  const { Icon, color } = status(item);
  return (
    <Icon
      size={15}
      color={color}
      aria-hidden
      style={{ flexShrink: 0 }}
      className={item.status === 'in_progress' ? 'ci-running' : undefined}
    />
  );
}
function Progress({ completed, total }: { completed: number; total: number }) {
  return (
    <div
      role="progressbar"
      aria-label="Jobs completed"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={completed}
      style={{
        height: 4,
        background: 'var(--bg-4)',
        borderRadius: 'var(--r-1)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: `${total ? (completed / total) * 100 : 0}%`,
          height: '100%',
          background: 'var(--ok)',
        }}
      />
    </div>
  );
}
export function PipelineChip({ pr }: { pr: DashboardPR }) {
  const query = usePipeline(pr);
  const summary = summarizeJobs(query.data?.flatMap((run) => run.jobs) ?? []);
  if (pr.ciStatus !== 'pending' || query.error || !summary.total)
    return <CIStatusChip state={pr.ciStatus} compact />;
  return (
    <span
      title={`${summary.completed} of ${summary.total} GitHub Actions jobs complete; ${summary.running} running; ${summary.queued} queued. Job count is not time remaining.`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        whiteSpace: 'nowrap',
        color: 'var(--warn)',
        fontSize: 11,
      }}
    >
      <CIStatusChip state={pr.ciStatus} compact />
      <span className="mono">
        CI · {summary.completed}/{summary.total}
      </span>
      <span style={{ width: 40 }}>
        <Progress {...summary} />
      </span>
    </span>
  );
}
export interface RerunSplitButtonProps {
  hasFailed: boolean;
  disabled: boolean;
  pending: boolean;
  disabledReason?: string;
  allLabel?: string;
  allTitle?: string;
  failedTitle?: string;
  placement?: 'up' | 'down';
  align?: 'left' | 'right';
  compact?: boolean;
  onRerun: (mode: RerunMode) => void;
}

export function RerunSplitButton({
  hasFailed,
  disabled,
  pending,
  disabledReason,
  allLabel = 'Re-run CI',
  allTitle = 'Re-run all workflows for the latest commit',
  failedTitle = 'Re-run failed jobs and their dependents',
  placement = 'down',
  align = 'left',
  compact = false,
  onRerun,
}: RerunSplitButtonProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { isCompact } = useBreakpoint();

  useEffect(() => {
    if (disabled) setMenuOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!menuOpen) return;

    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        setMenuOpen(false);
      }
    }

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menuOpen]);

  const primaryMode: RerunMode = hasFailed ? 'failed' : 'all';
  const primaryLabel = hasFailed ? 'Re-run failed' : allLabel;
  const primaryTitle = disabled
    ? disabledReason
    : hasFailed
      ? failedTitle
      : allTitle;

  const height = isCompact ? 34 : compact ? 26 : 30;
  const fontSize = compact && !isCompact ? 11.5 : 12;
  const horizontalPad = compact && !isCompact ? '0 9px' : '0 11px';

  const baseButtonStyle = {
    height,
    border: '1px solid var(--line-2)',
    background: 'var(--bg-1)',
    color: 'var(--fg-1)',
    fontSize,
    fontWeight: 600,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1,
    display: 'inline-flex',
    alignItems: 'center',
  } as const;

  const trigger = (mode: RerunMode) => {
    setMenuOpen(false);
    onRerun(mode);
  };

  return (
    <div
      ref={rootRef}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'stretch',
      }}
    >
      <button
        type="button"
        onClick={() => trigger(primaryMode)}
        disabled={disabled}
        title={primaryTitle}
        style={{
          ...baseButtonStyle,
          padding: horizontalPad,
          borderRadius: 'var(--r-2) 0 0 var(--r-2)',
          gap: 6,
          whiteSpace: 'nowrap',
        }}
      >
        {pending ? (
          <Loader2 size={12} className="spin" aria-hidden />
        ) : (
          <RotateCw size={12} aria-hidden />
        )}
        {primaryLabel}
      </button>
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label="More re-run options"
        title={disabled ? disabledReason : 'More re-run options'}
        style={{
          ...baseButtonStyle,
          padding: isCompact ? '0 10px' : compact ? '0 5px' : '0 7px',
          borderLeft: 'none',
          borderRadius: '0 var(--r-2) var(--r-2) 0',
        }}
      >
        <ChevronDown size={12} aria-hidden />
      </button>
      {menuOpen && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            ...(placement === 'up'
              ? { bottom: 'calc(100% + 4px)' }
              : { top: 'calc(100% + 4px)' }),
            ...(align === 'right' ? { right: 0 } : { left: 0 }),
            minWidth: 180,
            padding: 4,
            background: 'var(--bg-2)',
            border: '1px solid var(--line-3)',
            borderRadius: 'var(--r-2)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
            zIndex: 60,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <button
            type="button"
            role="menuitem"
            disabled={!hasFailed}
            title={
              hasFailed ? failedTitle : 'No failed jobs to re-run'
            }
            onClick={() => trigger('failed')}
            style={{
              width: '100%',
              textAlign: 'left',
              padding: isCompact ? '10px 12px' : '6px 9px',
              border: 'none',
              borderRadius: 'var(--r-1)',
              background: 'transparent',
              color: hasFailed ? 'var(--fg-0)' : 'var(--fg-3)',
              fontSize: 12,
              fontWeight: 500,
              cursor: hasFailed ? 'pointer' : 'not-allowed',
              whiteSpace: 'nowrap',
            }}
          >
            Re-run failed jobs
          </button>
          <button
            type="button"
            role="menuitem"
            title={allTitle}
            onClick={() => trigger('all')}
            style={{
              width: '100%',
              textAlign: 'left',
              padding: isCompact ? '10px 12px' : '6px 9px',
              border: 'none',
              borderRadius: 'var(--r-1)',
              background: 'transparent',
              color: 'var(--fg-0)',
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Re-run all jobs
          </button>
        </div>
      )}
    </div>
  );
}

function JobRow({
  pr,
  job,
  runCompleted,
}: {
  pr: DashboardPR;
  job: PipelineJob;
  runCompleted: boolean;
}) {
  const token = useUIStore((s) => s.token);
  const { isCompact, isMobile } = useBreakpoint();
  const jobMutation = useRerunJob();
  const errorMessage = formatRerunError(jobMutation.error, token);
  const retryDisabled = !runCompleted || jobMutation.isPending;
  const retryTitle = !runCompleted
    ? 'Workflow is still running — wait for completion to re-run an individual job'
    : `Re-run job "${job.name}" (and any dependent jobs)`;

  const jobMeta = `${status(job).label}${
    pipelineDuration(job.started_at, job.completed_at)
      ? ` · ${pipelineDuration(job.started_at, job.completed_at)}`
      : ''
  }`;

  return (
    <div
      style={
        isCompact
          ? {
              background: 'var(--bg-1)',
              border: '1px solid var(--line-1)',
              borderRadius: 8,
              marginBottom: 8,
              padding: '0 12px',
            }
          : { borderBottom: '1px solid var(--line-1)' }
      }
    >
      <details open={job.status === 'in_progress' || isFailedRun(job)}>
        <summary
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            padding: isCompact ? '10px 0' : '12px 0',
            minHeight: isCompact ? 48 : undefined,
            cursor: 'pointer',
            flexWrap: isMobile ? 'nowrap' : 'wrap',
          }}
        >
          <StatusIcon item={job} />
          {isMobile ? (
            <span style={{ flex: 1, minWidth: 0 }}>
              <span
                style={{
                  display: 'block',
                  overflowWrap: 'anywhere',
                  fontSize: 13,
                  fontWeight: 500,
                  color: 'var(--fg-0)',
                }}
              >
                {job.name}
              </span>
              <span
                className="mono"
                style={{
                  display: 'block',
                  fontSize: 11,
                  color: 'var(--fg-2)',
                  marginTop: 2,
                }}
              >
                {jobMeta}
              </span>
            </span>
          ) : (
            <>
              <span style={{ overflowWrap: 'anywhere', flex: 1 }}>{job.name}</span>
              <span className="mono" style={{ fontSize: 12, color: 'var(--fg-2)' }}>
                {jobMeta}
              </span>
            </>
          )}
          {!pr.isMerged && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                flexShrink: 0,
              }}
            >
              {jobMutation.isSuccess && (
                <span
                  role="status"
                  style={{ fontSize: 11, color: 'var(--ok)' }}
                >
                  Queued
                </span>
              )}
              <button
                type="button"
                aria-label={`Re-run job ${job.name}`}
                title={retryTitle}
                disabled={retryDisabled}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  jobMutation.mutate({
                    repoNameWithOwner: pr.repoNameWithOwner,
                    headSha: pr.headSha,
                    jobId: job.id,
                    jobName: job.name,
                  });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
                }}
                onKeyUp={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
                }}
                style={{
                  width: isCompact ? 36 : 24,
                  height: isCompact ? 36 : 22,
                  padding: 0,
                  borderRadius: isCompact ? 7 : 'var(--r-1)',
                  border: '1px solid var(--line-2)',
                  background: isCompact ? 'var(--bg-2)' : 'var(--bg-1)',
                  color: 'var(--fg-1)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: retryDisabled ? 'not-allowed' : 'pointer',
                  opacity: retryDisabled ? 0.45 : 1,
                }}
              >
                {jobMutation.isPending ? (
                  <Loader2 size={isCompact ? 13 : 11} className="spin" aria-hidden />
                ) : (
                  <RotateCw size={isCompact ? 13 : 11} aria-hidden />
                )}
              </button>
            </span>
          )}
        </summary>
        <div
          style={{
            padding: isCompact ? '8px 0 12px 24px' : '0 0 12px 25px',
            borderTop: isCompact ? '1px solid var(--line-1)' : undefined,
          }}
        >
          {job.steps.map((step) => (
            <div
              key={step.number}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '7px 0',
                fontSize: 12,
              }}
            >
              <StatusIcon item={step} />
              <span style={{ flex: 1, overflowWrap: 'anywhere' }}>
                {step.name}
              </span>
              <span className="mono" style={{ color: 'var(--fg-2)' }}>
                {pipelineDuration(step.started_at, step.completed_at) ||
                  status(step).label}
              </span>
            </div>
          ))}
          {!job.steps.length && (
            <span style={{ color: 'var(--fg-2)', fontSize: 12 }}>
              No step details reported.
            </span>
          )}
        </div>
      </details>
      {errorMessage && (
        <div
          role="alert"
          style={{
            color: 'var(--err)',
            fontSize: 11.5,
            lineHeight: 1.4,
            padding: '0 0 10px 25px',
          }}
        >
          {errorMessage}
        </div>
      )}
    </div>
  );
}

function WorkflowRunSection({
  pr,
  run,
}: {
  pr: DashboardPR;
  run: PipelineRun;
}) {
  const token = useUIStore((s) => s.token);
  const runMutation = useRerunWorkflowRun();
  const [lastMode, setLastMode] = useState<RerunMode>('all');

  const summary = summarizeJobs(run.jobs);
  const runCompleted = run.status === 'completed';
  const runHasFailed = isFailedRun(run) || hasFailedJobs(run.jobs);
  const errorMessage = formatRerunError(runMutation.error, token);
  const statusText = errorMessage
    ? errorMessage
    : runMutation.isSuccess
      ? lastMode === 'failed'
        ? 'Re-running failed jobs'
        : 'Re-run started'
      : null;

  return (
    <section style={{ marginBottom: 24 }}>
      <div
        style={{
          display: 'flex',
          gap: 10,
          alignItems: 'center',
          flexWrap: 'wrap',
          marginBottom: statusText ? 6 : 14,
        }}
      >
        <StatusIcon item={run} />
        <strong style={{ fontWeight: 500 }}>{run.name ?? 'Workflow'}</strong>
        <span style={{ color: status(run).color, fontSize: 12 }}>
          {status(run).label}
        </span>
        <span
          style={{
            marginLeft: 'auto',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          {!pr.isMerged && (
            <RerunSplitButton
              hasFailed={runHasFailed}
              disabled={!runCompleted || runMutation.isPending}
              pending={runMutation.isPending}
              disabledReason={
                !runCompleted
                  ? 'Workflow is already running — GitHub cannot re-run unfinished workflows'
                  : undefined
              }
              allLabel="Re-run"
              allTitle="Re-run all jobs in this workflow"
              failedTitle="Re-run failed jobs and their dependents in this workflow"
              placement="down"
              align="right"
              compact
              onRerun={(mode) => {
                setLastMode(mode);
                runMutation.mutate({
                  repoNameWithOwner: pr.repoNameWithOwner,
                  headSha: pr.headSha,
                  runId: run.id,
                  runName: run.name,
                  mode,
                });
              }}
            />
          )}
          <a
            href={run.html_url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${run.name ?? 'workflow'} on GitHub`}
            style={{ color: 'var(--fg-2)', display: 'inline-flex' }}
          >
            <ExternalLink size={14} />
          </a>
        </span>
      </div>
      {statusText && (
        <div
          role={errorMessage ? 'alert' : 'status'}
          style={{
            fontSize: 11.5,
            color: errorMessage ? 'var(--err)' : 'var(--ok)',
            lineHeight: 1.4,
            marginBottom: 12,
          }}
        >
          {statusText}
        </div>
      )}
      {!!summary.total && (
        <>
          <Progress {...summary} />
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
              color: 'var(--fg-2)',
              fontSize: 12,
              margin: '8px 0 18px',
            }}
          >
            <span>
              {summary.completed} of {summary.total} jobs complete
            </span>
            <span>
              {summary.running} running · {summary.queued} queued
            </span>
          </div>
        </>
      )}
      {!summary.total && (
        <p style={{ color: 'var(--fg-2)' }}>No jobs reported yet.</p>
      )}
      {run.jobs.map((job) => (
        <JobRow
          key={job.id}
          pr={pr}
          job={job}
          runCompleted={runCompleted}
        />
      ))}
    </section>
  );
}

export function PipelineChecks({ pr }: { pr: DashboardPR }) {
  const query = usePipeline(pr, true);
  const { isMobile } = useBreakpoint();
  return (
    <div style={{ padding: isMobile ? 14 : 20 }}>
      {query.isLoading && <p role="status">Loading GitHub Actions…</p>}
      {query.error && (
        <div role="alert" style={{ color: 'var(--err)', marginBottom: 16 }}>
          {query.error.message}{' '}
          <button onClick={() => void query.refetch()}>Retry</button>
        </div>
      )}
      {query.data?.length === 0 && (
        <p style={{ color: 'var(--fg-2)' }}>
          No GitHub Actions runs found for this commit. External CI progress is
          available on{' '}
          <a href={`${pr.url}/checks`} target="_blank" rel="noreferrer">
            GitHub
          </a>
          .
        </p>
      )}
      {query.data?.map((run) => (
        <WorkflowRunSection key={run.id} pr={pr} run={run} />
      ))}
      {!!query.data?.length && (
        <div style={{ color: 'var(--fg-2)', fontSize: 12 }}>
          Job completion, not time remaining.{' '}
          {query.isFetching
            ? 'Updating…'
            : `Updated ${new Date(query.dataUpdatedAt).toLocaleTimeString()}`}
        </div>
      )}
    </div>
  );
}
