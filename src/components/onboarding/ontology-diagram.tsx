'use client';

import { useEffect, useMemo } from 'react';
import dagre from '@dagrejs/dagre';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { EyeOff, Lock, ShieldOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { EntityType, Field, Ontology } from '@/lib/ontology/schema';
import '@xyflow/react/dist/style.css';

const EDGE_COLOR = '#64748b';

type Props = {
  ontology: Ontology;
  selected?: string;
  onSelect: (name: string) => void;
};

type OntologyNodeData = {
  entity: EntityType;
};

type OntologyNode = Node<OntologyNodeData, 'ontology'>;

const NODE_WIDTH = 250;
const FIELD_HEIGHT = 31;
const HEADER_HEIGHT = 78;
const MAX_VISIBLE_FIELDS = 8;

const nodeTypes = { ontology: OntologyNodeView };

export function OntologyDiagram({ ontology, selected, onSelect }: Props) {
  const layout = useMemo(() => createLayout(ontology, selected), [ontology, selected]);
  const [nodes, setNodes, onNodesChange] = useNodesState<OntologyNode>(layout.nodes);

  useEffect(() => {
    setNodes((current) => current.map((node) => ({ ...node, selected: node.id === selected })));
  }, [selected, setNodes]);

  useEffect(() => {
    setNodes(layout.nodes);
  }, [layout.nodes, setNodes]);

  // React Flow follows the system dark mode; a fixed light canvas keeps the arrows readable.
  return (
    <div className="h-[640px] overflow-hidden rounded-xl border bg-slate-50">
      <ReactFlow<OntologyNode, Edge>
        className="light"
        nodes={nodes}
        edges={layout.edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => onSelect(node.id)}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        nodesConnectable={false}
        nodesDraggable
        elementsSelectable
        minZoom={0.25}
        maxZoom={1.5}
      >
        <Background gap={18} size={1.2} color="#cbd5e1" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

function OntologyNodeView({ data, selected }: NodeProps<OntologyNode>) {
  const { entity } = data;
  const visibleFields = entity.fields.slice(0, MAX_VISIBLE_FIELDS);
  const remaining = entity.fields.length - visibleFields.length;

  return (
    <div
      className={`relative w-[250px] overflow-hidden rounded-lg border bg-card text-card-foreground shadow-sm ${
        selected ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : ''
      }`}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Handle type="source" position={Position.Right} isConnectable={false} />
      <div className="border-b px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="truncate font-medium">{entity.name}</div>
          {entity.role ? (
            <Badge className="shrink-0 text-[10px]" variant="secondary">
              {entity.role}
            </Badge>
          ) : null}
        </div>
        <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
          {entity.table}
        </div>
      </div>
      <div className="divide-y">
        {visibleFields.map((field) => (
          <FieldRow field={field} key={field.name} />
        ))}
        {remaining > 0 ? (
          <div className="px-3 py-2 text-[11px] text-muted-foreground">+{remaining} more</div>
        ) : null}
      </div>
    </div>
  );
}

function FieldRow({ field }: { field: Field }) {
  return (
    <div className="flex min-h-[31px] items-center gap-2 px-3 py-1 text-xs">
      <span className="min-w-0 flex-1 truncate">{field.name}</span>
      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{field.type}</span>
      <PrivacyIcon privacy={field.privacy} />
    </div>
  );
}

function PrivacyIcon({ privacy }: { privacy: Field['privacy'] }) {
  if (privacy === 'personal') {
    return (
      <Lock aria-label="Personal: masked in traces and reports" className="size-3.5 text-amber-600">
        <title>Personal: masked in traces and reports</title>
      </Lock>
    );
  }
  if (privacy === 'sensitive') {
    return (
      <ShieldOff aria-label="Sensitive: never read" className="size-3.5 text-red-600">
        <title>Sensitive: never read</title>
      </ShieldOff>
    );
  }
  return <EyeOff className="invisible size-3.5" aria-hidden="true" />;
}

function createLayout(ontology: Ontology, selected?: string) {
  const graph = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  graph.setGraph({ rankdir: 'LR', nodesep: 42, ranksep: 110, marginx: 30, marginy: 30 });

  ontology.types.forEach((entity) => {
    graph.setNode(entity.name, {
      width: NODE_WIDTH,
      height: nodeHeight(entity),
    });
  });
  ontology.relations.forEach((relation) => {
    graph.setEdge(relation.from, relation.to);
  });
  dagre.layout(graph);

  const nodes = ontology.types.map<OntologyNode>((entity) => {
    const position = graph.node(entity.name);
    return {
      id: entity.name,
      type: 'ontology',
      position: {
        x: position.x - NODE_WIDTH / 2,
        y: position.y - nodeHeight(entity) / 2,
      },
      data: { entity },
      selected: entity.name === selected,
      draggable: true,
    };
  });

  const edges = ontology.relations.map<Edge>((relation, index) => ({
    id: `${relation.from}-${relation.to}-${relation.name}-${index}`,
    source: relation.from,
    target: relation.to,
    type: 'smoothstep',
    label: relation.name.replaceAll('_', ' '),
    style: { stroke: EDGE_COLOR, strokeWidth: 1.6 },
    markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLOR, width: 18, height: 18 },
    labelStyle: { fontSize: 11, fill: '#334155' },
    labelBgStyle: { fill: '#ffffff', stroke: '#e2e8f0' },
    labelBgPadding: [4, 2],
    labelBgBorderRadius: 4,
  }));

  return { nodes, edges };
}

function nodeHeight(entity: EntityType) {
  return HEADER_HEIGHT + Math.min(entity.fields.length, MAX_VISIBLE_FIELDS) * FIELD_HEIGHT + 8;
}
