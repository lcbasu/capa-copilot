import React, { useEffect, useState } from 'react';
import ForgeReconciler, { LoadingButton, Heading, Inline, Label, Link, List, ListItem, SectionMessage, Stack, Strong, Text, Textfield } from '@forge/react';
import { call, isErr } from './call';
import type { AppConfig } from '../backend/config';
import type { LoadResult } from '../backend/loader';


function Admin() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [projectKey, setProjectKey] = useState('QUAL');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LoadResult | null>(null);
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

  const loadData = async () => {
    setBusy(true);
    setError(null);
    const res = await call<LoadResult>('loadSampleData', { projectKey });
    setBusy(false);
    if (isErr(res)) setError(res.error);
    else {
      setResult(res);
      setConfig({ ...(config ?? { projectKey }), projectKey: res.projectKey, ...(res.spaceKey ? { spaceKey: res.spaceKey } : {}) });
    }
  };

  return (
    <Stack space="space.200">
      <Heading size="medium">CAPA Copilot</Heading>
      <Text>
        Load a labelled sample plant to try CAPA Copilot: 40 closed nonconformances with root causes and fixes, and 5 open ones. Every issue is
        labelled <Strong>capa-demo</Strong> and says DEMO DATA. Running it again adds only what is missing.
      </Text>
      <Text>
        Current quality project: <Strong>{config?.projectKey ?? '…'}</Strong> · 8D space: <Strong>{config?.spaceKey ?? 'not set'}</Strong>
      </Text>
      <Stack space="space.050">
        <Label labelFor="projectKey">Quality project key (created if it does not exist)</Label>
        <Inline space="space.100" alignBlock="center">
          <Textfield id="projectKey" name="projectKey" value={projectKey} onChange={(e) => setProjectKey(e.target.value.toUpperCase())} />
          <LoadingButton appearance="primary" isLoading={busy} onClick={loadData}>
            Load sample plant data
          </LoadingButton>
        </Inline>
      </Stack>
      {error && (
        <SectionMessage appearance="error" title="Could not load sample data">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {result && (
        <SectionMessage appearance="success" title={`Sample plant ready in ${result.projectKey}`}>
          <Stack space="space.100">
            <Text>
              {result.projectCreated ? 'Project created. ' : ''}
              {result.issuesCreated} issues created, {result.issuesExisting} already there, {result.issuesResolved} closed.
              {result.spaceKey ? ` 8D reports go to Confluence space ${result.spaceKey}${result.spaceCreated ? ' (created)' : ''}.` : ''}
            </Text>
            {result.spaceError && <Text>Confluence space not set up: {result.spaceError}</Text>}
            <Text>Open one of these and look at the CAPA Copilot panel:</Text>
            <List type="unordered">
              {result.openIssues.map((i) => (
                <ListItem key={i.key}>
                  <Link href={`/browse/${i.key}`}>{i.key}</Link> {i.summary}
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
