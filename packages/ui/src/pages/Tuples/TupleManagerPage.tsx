import { DeleteOutlined, PlusOutlined, ReloadOutlined, UploadOutlined } from '@ant-design/icons';
import { useAuthorizationModel, useTypeTuples, useWriteTuples } from '@api/openfga';
import type { TupleKey } from '@openfga-admin/shared';
import { normalizeUser, orderTypes, relationsOfType, subjectHints } from '@utils/tuples';
import {
  Alert,
  App,
  AutoComplete,
  Button,
  Card,
  Input,
  message,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Switch,
  Tabs,
  Typography,
} from 'antd';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AddTupleModal } from './components/AddTupleModal';
import { BulkImportDrawer } from './components/BulkImportDrawer';
import { EditTupleModal } from './components/EditTupleModal';
import { TupleTable } from './components/TupleTable';
import { UserLookup } from './components/UserLookup';

const { Title, Text } = Typography;

type Mode = 'type' | 'user';

export default function TupleManagerPage() {
  const { notification } = App.useApp();
  const [params, setParams] = useSearchParams();
  const { data: model } = useAuthorizationModel();
  const writeTuples = useWriteTuples();

  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editing, setEditing] = useState<TupleKey | undefined>();
  const [selected, setSelected] = useState<TupleKey[]>([]);
  const [ignoreMissing, setIgnoreMissing] = useState(false);

  const mode: Mode = params.get('mode') === 'user' ? 'user' : 'type';
  const userParam = params.get('user') ?? '';
  const relation = params.get('relation') ?? undefined;
  const objectId = params.get('id') ?? undefined;
  const subjectParam = params.get('subject') ?? undefined;
  const showOrphans = params.get('orphans') === '1';

  // Types that can hold tuples (have relations); `user` and friends are skipped.
  const types = useMemo(
    () => orderTypes((model?.type_definitions ?? []).filter((t) => t.relations).map((t) => t.type)),
    [model]
  );
  const type =
    params.get('type') && types.includes(params.get('type') as string)
      ? (params.get('type') as string)
      : types[0];
  const linkableTypes = useMemo(() => ['role', 'module'].filter((t) => types.includes(t)), [types]);

  const update = (next: Record<string, string | undefined>, replace = false) => {
    const copy = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) copy.set(k, v);
      else copy.delete(k);
    }
    setParams(copy, { replace });
    setSelected([]);
  };

  const search = useMemo(
    () => ({ type, user: subjectParam, relation, objectId }),
    [type, subjectParam, relation, objectId]
  );
  const typeQuery = useTypeTuples(search, model, showOrphans);

  const handleDelete = async (key: TupleKey) => {
    try {
      await writeTuples.mutateAsync({ deletes: [key] });
      notification.success({
        message: 'Tuple deleted',
        description: <Text>{`${key.user} → ${key.relation} → ${key.object}`}</Text>,
        duration: 4,
      });
    } catch (error) {
      message.error(`Failed to delete tuple: ${(error as Error).message}`);
    }
  };

  const handleBulkDelete = async () => {
    try {
      await writeTuples.mutateAsync({ deletes: selected });
      notification.success({ message: `Deleted ${selected.length} tuples`, duration: 4 });
      setSelected([]);
    } catch (error) {
      message.error(`Failed to delete tuples: ${(error as Error).message}`);
    }
  };

  // role:CS / role:CS#assignee -> who holds it on module tab; module:x -> who can do what on it.
  const openRef = (ref: string) => {
    const [head] = ref.split('#');
    const refType = head.split(':')[0];
    if (refType === 'role') {
      update({
        mode: 'type',
        type: 'module',
        subject: `${head}#assignee`,
        relation: undefined,
        id: undefined,
      });
    } else if (refType === 'module') {
      update({
        mode: 'type',
        type: 'module',
        id: head.slice('module:'.length),
        subject: undefined,
        relation: undefined,
      });
    }
  };

  const hints = type ? subjectHints(model, type, relation) : [];
  const hasFilter = !!(subjectParam || relation || objectId);

  return (
    <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
      <Card size="small">
        <Space style={{ width: '100%', justifyContent: 'space-between' }} wrap>
          <Space size="large" wrap>
            <Title level={4} style={{ margin: 0 }}>
              Tuples
            </Title>
            <Segmented
              value={mode}
              onChange={(v) => update({ mode: v === 'user' ? 'user' : undefined })}
              options={[
                { label: 'By type', value: 'type' },
                { label: 'By user', value: 'user' },
              ]}
            />
          </Space>
          <Space>
            <Button
              icon={<ReloadOutlined />}
              onClick={() => typeQuery.refetch()}
              loading={typeQuery.isFetching}
            >
              Refresh
            </Button>
            <Button icon={<UploadOutlined />} onClick={() => setShowImport(true)}>
              Import
            </Button>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowAdd(true)}>
              Add tuple
            </Button>
          </Space>
        </Space>
      </Card>

      {mode === 'user' ? (
        <UserLookup
          key={userParam}
          user={userParam}
          onUserChange={(u) => update({ user: u || undefined })}
          types={types}
          linkableTypes={linkableTypes}
          onOpenRef={openRef}
          onDelete={handleDelete}
          onEdit={setEditing}
          model={model}
          showOrphans={showOrphans}
          onShowOrphans={(v) => update({ orphans: v ? '1' : undefined })}
        />
      ) : (
        <Card size="small" styles={{ body: { paddingTop: 0 } }}>
          <Tabs
            activeKey={type}
            onChange={(key) =>
              update({ type: key, relation: undefined, subject: undefined, id: undefined })
            }
            items={types.map((t) => ({ key: t, label: t }))}
          />

          <Space wrap style={{ marginBottom: 16, width: '100%' }}>
            <AutoComplete
              key={`s-${type}-${subjectParam ?? ''}`}
              style={{ width: 280 }}
              placeholder="Subject: user:<uuid>, role:CS#assignee"
              defaultValue={subjectParam}
              options={hints.map((h) => ({ value: h, label: h }))}
              allowClear
              onSelect={(v: string) => v.endsWith(':') || update({ subject: v })}
              onClear={() => update({ subject: undefined })}
            >
              <Input.Search
                onSearch={(v) => update({ subject: v ? normalizeUser(v) : undefined })}
              />
            </AutoComplete>
            <Select
              style={{ width: 200 }}
              placeholder="Relation"
              allowClear
              value={relation}
              onChange={(v) => update({ relation: v })}
              options={relationsOfType(model, type ?? '').map((r) => ({ value: r, label: r }))}
            />
            <Input.Search
              key={`o-${type}-${objectId ?? ''}`}
              style={{ width: 220 }}
              placeholder="Object id (exact)"
              defaultValue={objectId}
              allowClear
              onSearch={(v) => update({ id: v.trim() || undefined })}
            />
            <Space size={8}>
              <Switch
                size="small"
                checked={showOrphans}
                onChange={(v) => update({ orphans: v ? '1' : undefined })}
              />
              <Text type="secondary" className="tuple-count">
                Show orphaned ({typeQuery.orphans})
              </Text>
            </Space>
            {hasFilter && (
              <Button
                onClick={() => update({ subject: undefined, relation: undefined, id: undefined })}
              >
                Clear filters
              </Button>
            )}
            {selected.length > 0 && (
              <Space>
                <Switch size="small" checked={ignoreMissing} onChange={setIgnoreMissing} />
                <Text type="secondary">Ignore missing</Text>
                <Popconfirm
                  title={`Delete ${selected.length} selected tuples?`}
                  onConfirm={handleBulkDelete}
                  okText="Delete all"
                  okButtonProps={{ danger: true }}
                >
                  <Button danger icon={<DeleteOutlined />}>
                    Delete {selected.length}
                  </Button>
                </Popconfirm>
              </Space>
            )}
          </Space>

          {typeQuery.isError && (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: 12 }}
              title={(typeQuery.error as Error).message}
            />
          )}

          <TupleTable
            tuples={typeQuery.tuples}
            loading={typeQuery.isLoading}
            selected={selected}
            onSelect={setSelected}
            onDelete={handleDelete}
            onEdit={setEditing}
            model={model}
            onOpenRef={openRef}
            linkableTypes={linkableTypes}
            emptyText={hasFilter ? `No ${type} tuples match these filters` : `No ${type} tuples`}
            footer={
              <Space>
                <Text type="secondary" className="tuple-count">
                  {typeQuery.tuples.length} loaded
                  {typeQuery.scanned > typeQuery.tuples.length
                    ? `, ${typeQuery.scanned} tuples scanned`
                    : ''}
                  {!showOrphans && typeQuery.orphans > 0
                    ? `, ${typeQuery.orphans} hidden (not in current model)`
                    : ''}
                </Text>
                {typeQuery.hasNextPage && (
                  <Button
                    onClick={() => typeQuery.fetchNextPage()}
                    loading={typeQuery.isFetchingNextPage}
                  >
                    Load more
                  </Button>
                )}
              </Space>
            }
          />
        </Card>
      )}

      <EditTupleModal tuple={editing} onClose={() => setEditing(undefined)} />
      <AddTupleModal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onAdded={() => typeQuery.refetch()}
        defaultType={mode === 'type' ? type : undefined}
      />
      <BulkImportDrawer
        open={showImport}
        onClose={() => setShowImport(false)}
        onComplete={() => {
          setShowImport(false);
          typeQuery.refetch();
        }}
      />
    </Space>
  );
}
