import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { TurnInspection } from '@/lib/frontline/types';

type Props = { inspection: TurnInspection | null };

export function DecisionInspector({ inspection }: Props) {
  if (!inspection) {
    return (
      <Card className="md:sticky md:top-6">
        <CardHeader>
          <CardTitle>What happened</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Send a message to see how the agent routes it, which records it reads and how it
            decides.
          </p>
        </CardContent>
      </Card>
    );
  }

  const { route, tools, decision, image } = inspection;

  return (
    <Card className="md:sticky md:top-6">
      <CardHeader>
        <CardTitle>What happened</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {image ? (
          <section className="space-y-2">
            <p className="font-medium">Image check</p>
            <div className="flex flex-wrap gap-2">
              <Badge variant="outline">{image.kind}</Badge>
              <Badge
                variant={image.confidence < 0.6 || !image.readable ? 'destructive' : 'secondary'}
              >
                confidence {Math.round(image.confidence * 100)}%
              </Badge>
            </div>
            <p className="text-muted-foreground">{image.summary}</p>
            {image.damageVisible !== null ? (
              <p>Damage visible: {image.damageVisible ? 'yes' : 'no'}</p>
            ) : null}
            {image.documentType ? (
              <p>
                Document: {image.documentType}
                {image.documentComplete === null
                  ? ''
                  : image.documentComplete
                    ? ' (looks complete)'
                    : ' (incomplete)'}
              </p>
            ) : null}
            {image.problems.length > 0 ? (
              <ul className="list-inside list-disc text-amber-700 dark:text-amber-300">
                {image.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : null}
            <p className="text-xs text-muted-foreground">The image itself was not kept.</p>
          </section>
        ) : null}
        <section className="space-y-2">
          <h3 className="font-medium">Route</h3>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">{route.caseType}</Badge>
            <Badge variant={route.needsDecision ? 'default' : 'outline'}>
              {route.needsDecision ? 'Needs a decision' : 'No decision needed'}
            </Badge>
          </div>
          <dl className="space-y-1 text-muted-foreground">
            <div className="flex justify-between gap-4">
              <dt>Request type</dt>
              <dd>{route.requestType ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Reference</dt>
              <dd>{route.reference ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Wants a person</dt>
              <dd>{route.wantsPerson ? 'Yes' : 'No'}</dd>
            </div>
          </dl>
          <p className="text-muted-foreground">{route.reason}</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Tools</h3>
          {tools.length === 0 ? <p className="text-muted-foreground">No records read.</p> : null}
          {tools.map((tool, index) => (
            <div className="space-y-1" key={`${tool.name}-${index}`}>
              <p>
                {tool.ok ? '✓' : '✗'} {tool.name}
              </p>
              <div className="flex flex-wrap gap-1">
                {tool.records.map((record) => (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs" key={record}>
                    {record}
                  </code>
                ))}
              </div>
            </div>
          ))}
        </section>

        {decision ? (
          <section className="space-y-2">
            <h3 className="font-medium">Decision</h3>
            <p>{decision.outcome === 'human_request' ? 'Request for a person' : 'Hand-over'}</p>
            <p className="text-muted-foreground">
              {decision.rule?.text ?? 'No rule (safety default)'}
            </p>
            <p className="text-muted-foreground">
              Handled by{' '}
              {decision.owner
                ? `${decision.owner.name}${decision.owner.role ? ` · ${decision.owner.role}` : ''}`
                : 'the team'}
            </p>
            <Badge variant={decision.priority === 'Urgent' ? 'destructive' : 'secondary'}>
              {decision.priority}
            </Badge>
            <p>{decision.reason}</p>
            <p className="font-medium">Facts used</p>
            {decision.factsUsed.length > 0 ? (
              <ul className="list-inside list-disc font-mono text-xs text-muted-foreground">
                {decision.factsUsed.map((fact) => (
                  <li key={fact}>{fact}</li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">None needed.</p>
            )}
            <p className="font-medium">Checks</p>
            {decision.problems.length > 0 ? (
              <ul className="list-inside list-disc text-amber-700 dark:text-amber-300">
                {decision.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">All checks passed</p>
            )}
          </section>
        ) : null}
        {inspection.requestPageId ? (
          <p className="text-muted-foreground">Request created in Notion.</p>
        ) : null}
        {inspection.rewritten ? (
          <p className="text-amber-700 dark:text-amber-300">
            The reply promised an outcome and was rewritten.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
