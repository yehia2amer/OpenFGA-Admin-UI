import { useAuthorizationModel, useUpdateTuple } from '@api/openfga';
import type { TupleKey } from '@openfga-admin/shared';
import { planTupleUpdate, relationsOfType, subjectHints, typeOf } from '@utils/tuples';
import { Alert, App, AutoComplete, Form, Input, Modal, Select } from 'antd';
import { useMemo } from 'react';

interface FormValues {
  object: string;
  relation: string;
  user: string;
  conditionName?: string;
  context?: string;
}

function toFormValues(key: TupleKey): FormValues {
  return {
    object: key.object,
    relation: key.relation,
    user: key.user,
    conditionName: key.condition?.name,
    context: key.condition?.context ? JSON.stringify(key.condition.context, null, 2) : undefined,
  };
}

function parseContext(text?: string): Record<string, unknown> | undefined {
  if (!text?.trim()) return undefined;
  const value = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Context must be a JSON object');
  }
  return value as Record<string, unknown>;
}

function toKey(values: FormValues): TupleKey {
  const context = values.conditionName ? parseContext(values.context) : undefined;
  return {
    user: values.user.trim(),
    relation: values.relation.trim(),
    object: values.object.trim(),
    ...(values.conditionName
      ? { condition: { name: values.conditionName, ...(context ? { context } : {}) } }
      : {}),
  };
}

interface EditTupleModalProps {
  tuple?: TupleKey;
  onClose: () => void;
}

export function EditTupleModal({ tuple, onClose }: EditTupleModalProps) {
  const { notification, message } = App.useApp();
  const { data: model } = useAuthorizationModel();
  const update = useUpdateTuple();
  const [form] = Form.useForm<FormValues>();
  const values = Form.useWatch([], form);

  const conditionNames = Object.keys(model?.conditions ?? {});
  const objectType = values?.object?.includes(':') ? typeOf(values.object) : undefined;

  // Re-evaluated on every edit: how the change would be saved
  const steps = useMemo(() => {
    if (!tuple || !values?.object || !values.relation || !values.user) return undefined;
    try {
      return planTupleUpdate(tuple, toKey(values));
    } catch {
      return undefined;
    }
  }, [tuple, values]);

  const handleSave = async (formValues: FormValues) => {
    if (!tuple) return;
    try {
      await update.mutateAsync({ oldKey: tuple, newKey: toKey(formValues) });
      notification.success({
        message: 'Tuple updated',
        description: `${formValues.user} → ${formValues.relation} → ${formValues.object}`,
        duration: 4,
      });
      onClose();
    } catch (error) {
      message.error(`Failed to update tuple: ${(error as Error).message}`, 8);
    }
  };

  return (
    <Modal
      title="Edit tuple"
      open={!!tuple}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="Save"
      okButtonProps={{ disabled: !steps || steps.length === 0 }}
      confirmLoading={update.isPending}
      width={600}
      destroyOnHidden
      afterOpenChange={(visible) => {
        if (visible && tuple) form.setFieldsValue(toFormValues(tuple));
      }}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={handleSave}
        initialValues={tuple && toFormValues(tuple)}
      >
        <Form.Item name="object" label="Object" rules={[{ required: true, message: 'Required' }]}>
          <Input />
        </Form.Item>
        <Form.Item
          name="relation"
          label="Relation"
          rules={[{ required: true, message: 'Required' }]}
        >
          <AutoComplete
            options={(objectType ? relationsOfType(model, objectType) : []).map((r) => ({
              value: r,
              label: r,
            }))}
          />
        </Form.Item>
        <Form.Item name="user" label="User" rules={[{ required: true, message: 'Required' }]}>
          <AutoComplete
            options={(objectType ? subjectHints(model, objectType, values?.relation) : []).map(
              (h) => ({ value: h, label: h })
            )}
          >
            <Input />
          </AutoComplete>
        </Form.Item>
        <Form.Item name="conditionName" label="Condition">
          <Select
            allowClear
            placeholder="None"
            options={conditionNames.map((c) => ({ value: c, label: c }))}
          />
        </Form.Item>
        {values?.conditionName && (
          <Form.Item
            name="context"
            label="Condition context (JSON)"
            rules={[
              {
                validator: async (_, value) => {
                  try {
                    parseContext(value);
                  } catch (e) {
                    throw new Error(
                      e instanceof SyntaxError ? 'Invalid JSON' : (e as Error).message
                    );
                  }
                },
              },
            ]}
          >
            <Input.TextArea rows={4} spellCheck={false} style={{ fontFamily: 'monospace' }} />
          </Form.Item>
        )}

        {steps && steps.length > 0 && (
          <Alert
            type={steps.length === 1 ? 'info' : 'warning'}
            showIcon
            title={
              steps.length === 1
                ? 'Saved in one atomic request: the old tuple is deleted and the new one written'
                : 'Saved in two requests: delete, then write. If the write fails the original is restored'
            }
          />
        )}
      </Form>
    </Modal>
  );
}
