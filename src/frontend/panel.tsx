import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, { useProductContext, Box, ButtonGroup, LoadingButton, Inline, Link, Lozenge, SectionMessage, Spinner, Stack, Strong, Text, xcss } from '@forge/react';
import { call, isErr } from './call';
import type { AnalysisView } from '../backend/analysis-service';
import type { CapaTasksResult, EightDResult } from '../backend/capa-service';


const card = xcss({ padding: 'space.100', borderRadius: 'border.radius', backgroundColor: 'color.background.neutral.subtle', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid' });

function matchAppearance(pct: number): 'success' | 'inprogress' | 'default' {
  if (pct >= 75) return 'success';
  if (pct >= 50) return 'inprogress';
  return 'default';
}

function Panel() {
  const site = useProductContext()?.siteUrl ?? '';
  const [view, setView] = useState<AnalysisView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'8d' | 'capa' | 'refresh' | null>(null);
  const [page, setPage] = useState<EightDResult | null>(null);
  const [tasks, setTasks] = useState<CapaTasksResult | null>(null);

  const load = useCallback(async (refresh = false) => {
    setError(null);
    const res = await call<AnalysisView>('getAnalysis', { refresh });
    if (isErr(res)) setError(res.error);
    else setView(res);
  }, []);

  useEffect(() => {
    // First paint from the KVS cache, then check Jira for edits in the background.
    let live = true;
    void (async () => {
      const t0 = Date.now();
      const first = await call<AnalysisView>('getAnalysis', { fast: true });
      console.log(`[capa-copilot] panel first invoke ${Date.now() - t0} ms`, isErr(first) ? 'error' : first.unverified ? 'fast path' : 'full path');
      if (!live) return;
      if (isErr(first)) setError(first.error);
      else setView(first);
      if (!isErr(first) && !first.unverified) return;
      const checked = await call<AnalysisView>('getAnalysis', {});
      if (!live) return;
      if (isErr(checked)) {
        if (isErr(first)) setError(checked.error);
      } else setView(checked);
    })();
    return () => {
      live = false;
    };
  }, []);

  const run = async (kind: '8d' | 'capa') => {
    setBusy(kind);
    setError(null);
    const res = await call<EightDResult | CapaTasksResult>(kind === '8d' ? 'draft8D' : 'createCapaTasks');
    setBusy(null);
    if (isErr(res)) setError(res.error);
    else if (kind === '8d') setPage(res as EightDResult);
    else setTasks(res as CapaTasksResult);
  };

  if (!view && !error) return <Spinner label="Finding similar nonconformances" />;
  if (!view) return <SectionMessage appearance="error" title="CAPA Copilot">{<Text>{error}</Text>}</SectionMessage>;
  if (!view.applicable)
    return (
      <Text>
        CAPA Copilot works on nonconformances in project <Strong>{view.projectKey}</Strong>. A Jira admin can change this on the CAPA Copilot admin page.
      </Text>
    );

  const a = view.analysis!;
  return (
    <Stack space="space.150">
      {error && (
        <SectionMessage appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      <SectionMessage appearance={a.containment.severity === 'Critical' ? 'error' : 'warning'} title={a.containment.headline}>
        <Text>Severity {a.containment.severity}{a.containment.dueAt ? `, due ${a.containment.dueAt.replace('T', ' ').slice(0, 16)} UTC` : ''}.</Text>
      </SectionMessage>

      <Text>
        <Strong>Similar past cases</Strong> ({a.matches.length} of {a.corpusSize} searched)
      </Text>
      {a.matches.length === 0 && <Text>No similar nonconformance found yet. The 8D draft will start from the 5 Whys and fishbone.</Text>}
      {a.matches.map((m, i) => (
        <Box key={m.key} xcss={card}>
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Text>
                <Strong>{i + 1}</Strong>
              </Text>
              <Link href={`${site}/browse/${m.key}`}>{m.key}</Link>
              <Lozenge appearance={matchAppearance(m.matchPercent)} isBold>{`${m.matchPercent}% match`}</Lozenge>
              {!m.resolved && <Lozenge appearance="moved">open</Lozenge>}
            </Inline>
            <Text>{m.summary}</Text>
            {m.rootCause && (
              <Text>
                <Strong>Root cause:</Strong> {m.rootCause}
              </Text>
            )}
            {m.correctiveAction && (
              <Text>
                <Strong>Fixed by:</Strong> {m.correctiveAction}
              </Text>
            )}
            <Text size="small" color="color.text.subtlest">
              {m.reasons.join(' · ')}
            </Text>
          </Stack>
        </Box>
      ))}

      <ButtonGroup label="CAPA actions">
        <LoadingButton appearance="primary" isLoading={busy === '8d'} isDisabled={!!busy} onClick={() => run('8d')}>
          Draft 8D report
        </LoadingButton>
        <LoadingButton isLoading={busy === 'capa'} isDisabled={!!busy} onClick={() => run('capa')}>
          Create CAPA tasks
        </LoadingButton>
        <LoadingButton
          appearance="subtle"
          isLoading={busy === 'refresh'}
          isDisabled={!!busy}
          onClick={async () => {
            setBusy('refresh');
            await load(true);
            setBusy(null);
          }}
        >
          Refresh
        </LoadingButton>
      </ButtonGroup>

      {page && (
        <SectionMessage appearance="success" title={page.created ? '8D draft created in Confluence' : '8D draft already exists'}>
          <Link href={page.url} openNewTab>
            {page.title}
          </Link>
        </SectionMessage>
      )}
      {tasks && (
        <SectionMessage appearance="success" title={tasks.created ? `${tasks.tasks.length} CAPA tasks created` : 'CAPA tasks already exist'}>
          <Stack space="space.050">
            {tasks.tasks.map((t) => (
              <Inline key={t.key} space="space.100">
                <Link href={`${site}/browse/${t.key}`}>{t.key}</Link>
                <Text>{t.summary}</Text>
              </Inline>
            ))}
          </Stack>
        </SectionMessage>
      )}
      <Text size="small" color="color.text.subtlest">
        {view.unverified ? 'Cached analysis, checking for edits…' : view.cached ? 'Cached analysis' : 'Fresh analysis'} · {new Date(a.computedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC · deterministic scoring, no AI cost
      </Text>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);
