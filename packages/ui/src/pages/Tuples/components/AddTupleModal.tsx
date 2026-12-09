import { useAuthorizationModel, useWriteTuples } from '@api/openfga';
import type { TupleKey } from '@openfga-admin/shared';
import { useConnectionStore } from '@store/connectionStore';
import { relationsOfType, subjectHints, typeOf } from '@utils/tuples';
import { Alert, App, AutoComplete, Divider, Form, Input, Modal, message, Typography } from 'antd';
import { useMemo, useState } from 'react';

const { Text } = Typography;

interface AddTupleModalProps {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
  /** Pre-fill when opened from a tab. */
  defaultType?: string;
}

export function AddTupleModal({ open, onClose, onAdded, defaultType }: AddTupleModalProps) {
  const { addRecentItem } = useConnectionStore();
  const { notification } = App.useApp();
  const { data: model } = useAuthorizationModel();
  const writeTuples = useWriteTuples();
  const [form] = Form.useForm<TupleKey>();
  const [objectType, setObjectType] = useState<string | undefined>(defaultType);

  const watchUser = Form.useWatch('user', form);
  const watchRelation = Form.useWatch('relation', form);
  const watchObject = Form.useWatch('object', form);

  const types = useMemo(() => model?.type_definitions?.map((t) => t.type) ?? [], [model]);

  const close = () => {
    setObjectType(defaultType);
    form.resetFields();
    onClose();
  };

  const handleAdd = async (values: TupleKey) => {
    try {
      await writeTuples.mutateAsync({ writes: [values] });
      notification.success({
        message: 'Tuple added',
        description: (
          <>
            <Text>{`${values.user} → ${values.relation} → ${values.object}`}</Text>
            <br />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Permission changes may take a moment to propagate.
            </Text>
          </>
        ),
        duration: 4,
      });
      addRecentItem({ type: 'tuple', value: `${values.user} ${values.relation} ${values.object}` });
      close();
      onAdded();
    } catch (error) {
      message.error(`Failed to add tuple: ${(error as Error).message}`);
    }
  };

  const hints = objectType ? subjectHints(model, objectType, watchRelation) : [];

  return (
    <Modal
      title="Add relationship tuple"
      open={open}
      onCancel={close}
      onOk={() => form.submit()}
      confirmLoading={writeTuples.isPending}
      width={600}
      destroyOnHidden
      afterOpenChange={(visible) => {
        if (visible && defaultType) {
          form.setFieldValue('object', `${defaultType}:`);
          setObjectType(defaultType);
        }
      }}
    >
      <Form form={form} layout="vertical" onFinish={handleAdd}>
        <Alert
          title="A tuple reads: user has relation on object"
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
        />

        <Form.Item
          name="object"
          label="Object"
          rules={[{ required: true, message: 'Object is required' }]}
          tooltip="The resource, e.g. module:portal or role:CS"
        >
          <AutoComplete
            placeholder="e.g. role:CS"
            options={types.map((t) => ({ value: `${t}:`, label: `${t}:` }))}
            filterOption={(input, option) =>
              (option?.value as string)?.toLowerCase().includes(input.toLowerCase())
            }
            onChange={(value) => {
              form.setFieldValue('relation', undefined);
              setObjectType(value.includes(':') ? typeOf(value) : undefined);
            }}
          />
        </Form.Item>

        <Form.Item
          name="relation"
          label="Relation"
          rules={[{ required: true, message: 'Relation is required' }]}
        >
          <AutoComplete
            placeholder={objectType ? 'Select a relation' : 'Enter the object first'}
            disabled={!objectType}
            options={(objectType ? relationsOfType(model, objectType) : []).map((r) => ({
              value: r,
              label: r,
            }))}
          />
        </Form.Item>

        <Form.Item
          name="user"
          label="User"
          rules={[{ required: true, message: 'User is required' }]}
          tooltip="user:<uuid>, user:* or role:CS#assignee"
          extra={hints.length > 0 ? `Allowed by the model: ${hints.join(', ')}` : undefined}
        >
          <AutoComplete
            placeholder="e.g. user:7c9e6679-…"
            options={hints.map((h) => ({ value: h, label: h }))}
            filterOption={(input, option) =>
              (option?.value as string)?.toLowerCase().includes(input.toLowerCase())
            }
          >
            <Input />
          </AutoComplete>
        </Form.Item>

        <Divider />
        <Text type="secondary">
          Preview: <Text code>{watchUser || '?'}</Text> has <Text code>{watchRelation || '?'}</Text>{' '}
          on <Text code>{watchObject || '?'}</Text>
        </Text>
      </Form>
    </Modal>
  );
}
