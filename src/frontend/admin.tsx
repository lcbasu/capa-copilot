import React, { useEffect, useState } from 'react';
import ForgeReconciler, { useProductContext, Heading, Inline, Label, Link, List, ListItem, LoadingButton, ProgressBar, SectionMessage, Stack, Strong, Text, Textfield } from '@forge/react';
import { call, isErr } from './call';
import type { AppConfig } from '../backend/config';
import type { LoadState, LoadStep } from '../backend/loader';

function Admin() {
  const site = useProductContext()?.siteUrl ?? '';
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [projectKey, setProjectKey] = useState('QUAL');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<LoadStep | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void call<AppConfig>('getStatus').then((res) => {
      if (isErr(res)) setError(res.error);
      else {
        setConfig(res);
        setProjectKey(res.projectKey);
      }
    });
  }, []);

  /** Each call does one bounded step (create project, 15 issues, close 12, set up the space). */
  const loadData = async () => {
    setBusy(true);
    setError(null);
    setStep(null);
    let state: LoadState = {};
    for (let i = 0; i < 40; i++) {
      const res = await call<LoadStep>('sampleDataStep', { projectKey, state });
      if (isErr(res)) {
        setError(res.error);
        break;
      }
      setStep(res);
      state = res.state;
      if (res.finished) {
        setConfig({ ...(config ?? { projectKey }), projectKey: res.projectKey, ...(res.result?.spaceKey ? { spaceKey: res.result.spaceKey } : {}) });
        break;
      }
    }
    setBusy(false);
  };

  const p = step?.progress;
  const fraction = p ? (p.present + p.closed) / (p.total + p.toClose) : 0;
  const result = step?.result;

  return (
    <Stack space="space.200">
      <Heading size="medium">CAPA Copilot</Heading>
      <Text>
        Load a labelled sample plant to try CAPA Copilot: 40 closed nonconformances with root causes and fixes, and 5 open ones, each with a similar case in
        history. Every issue is labelled <Strong>capa-demo</Strong> and says DEMO DATA. Running it again adds only what is missing.
      </Text>
      <Text>
        Current quality project: <Strong>{config?.projectKey ?? '…'}</Strong> · 8D space: <Strong>{config?.spaceKey ?? 'not set'}</Strong>
      </Text>
      <Stack space="space.050">
        <Label labelFor="projectKey">Quality project key (created if it does not exist; needs Jira admin)</Label>
        <Inline space="space.100" alignBlock="center">
          <Textfield id="projectKey" name="projectKey" value={projectKey} onChange={(e) => setProjectKey(e.target.value.toUpperCase())} />
          <LoadingButton appearance="primary" isLoading={busy} onClick={loadData}>
            Load sample plant data
          </LoadingButton>
        </Inline>
      </Stack>
      {busy && step && p && (
        <Stack space="space.050">
          <Text>
            {step.message} {p.present} of {p.total} issues, {p.closed} of {p.toClose} closed.
          </Text>
          <ProgressBar value={fraction} ariaLabel="Loading sample plant data" />
        </Stack>
      )}
      {error && (
        <SectionMessage appearance="error" title="Could not load sample data">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {result && (
        <SectionMessage appearance="success" title={`Sample plant ready in ${result.projectKey}`}>
          <Stack space="space.100">
            <Text>
              {result.issues} sample issues, {result.closed} closed with root causes.
              {result.spaceKey ? ` 8D reports go to Confluence space ${result.spaceKey}${result.spaceCreated ? ' (created)' : ''}.` : ''}
            </Text>
            {result.spaceError && <Text>Confluence space not set up: {result.spaceError}</Text>}
            <Text>Open one of these and look at the CAPA Copilot panel:</Text>
            <List type="unordered">
              {result.openIssues.map((i) => (
                <ListItem key={i.key}>
                  <Link href={`${site}/browse/${i.key}`}>{i.key}</Link> {i.summary}
                </ListItem>
              ))}
            </List>
          </Stack>
        </SectionMessage>
      )}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Admin />
  </React.StrictMode>,
);
