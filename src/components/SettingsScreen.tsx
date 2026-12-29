import { PayeeSettings } from "./Payees";
import { useEffect, useState } from "react";
import { Archive, GitMerge, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import type { MutateFinanceData } from "../api";
import type { AppData, Category, CategoryType, Tag } from "../shared/types";
import { AsyncButton, ConfirmButton, Field, Modal, Panel, StatusPill } from "./Common";

const categoryTypes: CategoryType[] = ["income", "expense", "transfer", "tax", "general"];
const blankCategoryDraft: Partial<Category> = { name: "", type: "general", color: "#22d3ee", icon: "", archived: false };
const blankTagDraft: Partial<Tag> = { name: "", color: "#94a3b8" };
const blankMerge = { from: "", to: "" };

export const SettingsScreen = ({ data, mutate }: { data: AppData; mutate: MutateFinanceData }) => {
  const [health, setHealth] = useState<{ dataDir?: string; mode?: string } | null>(null);
  const [categoryDraft, setCategoryDraft] = useState<Partial<Category>>(blankCategoryDraft);
  const [tagDraft, setTagDraft] = useState<Partial<Tag>>(blankTagDraft);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [categoryMergeModalOpen, setCategoryMergeModalOpen] = useState(false);
  const [tagMergeModalOpen, setTagMergeModalOpen] = useState(false);
  const [categoryMerge, setCategoryMerge] = useState(blankMerge);
  const [tagMerge, setTagMerge] = useState(blankMerge);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const dataPresent =
    data.payees.length > 0 ||
    data.accounts.length > 0 ||
    data.categories.length > 0 ||
    data.tags.length > 0 ||
    data.transactions.length > 0 ||
    data.transfers.length > 0 ||
    data.budgets.length > 0 ||
    Boolean(data.budgetPlans?.length) ||
    data.recurringRules.length > 0 ||
    (data.recurringRuleVersions?.length ?? 0) > 0 ||
    data.reconciliationRecords.length > 0;

  useEffect(() => {
    fetch("/health")
      .then((response) => response.json())
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  const openAddCategory = () => {
    setCategoryDraft({ ...blankCategoryDraft });
    setCategoryModalOpen(true);
  };

  const openEditCategory = (category: Category) => {
    setCategoryDraft({ ...category });
    setCategoryModalOpen(true);
  };

  const closeCategoryModal = () => {
    setCategoryModalOpen(false);
    setCategoryDraft({ ...blankCategoryDraft });
  };

  const saveCategory = async () => {
    const body = JSON.stringify(categoryDraft);
    if (categoryDraft.id) {
      await mutate(`/api/categories/${categoryDraft.id}`, { method: "PUT", body });
    } else {
      await mutate("/api/categories", { method: "POST", body });
    }
    closeCategoryModal();
  };

  const openCategoryMergeModal = () => {
    setCategoryMerge(blankMerge);
    setCategoryMergeModalOpen(true);
  };

  const closeCategoryMergeModal = () => {
    setCategoryMergeModalOpen(false);
    setCategoryMerge(blankMerge);
  };

  const mergeCategories = async () => {
    if (!categoryMerge.from || !categoryMerge.to || categoryMerge.from === categoryMerge.to) return;
    await mutate(`/api/categories/${categoryMerge.from}/merge`, {
      method: "POST",
      body: JSON.stringify({ targetCategoryId: categoryMerge.to })
    });
    closeCategoryMergeModal();
  };

  const openAddTag = () => {
    setTagDraft({ ...blankTagDraft });
    setTagModalOpen(true);
  };

  const openEditTag = (tag: Tag) => {
    setTagDraft({ ...tag });
    setTagModalOpen(true);
  };

  const closeTagModal = () => {
    setTagModalOpen(false);
    setTagDraft({ ...blankTagDraft });
  };

  const saveTag = async () => {
    const body = JSON.stringify(tagDraft);
    if (tagDraft.id) {
      await mutate(`/api/tags/${tagDraft.id}`, { method: "PUT", body });
    } else {
      await mutate("/api/tags", { method: "POST", body });
    }
    closeTagModal();
  };

  const openTagMergeModal = () => {
    setTagMerge(blankMerge);
    setTagMergeModalOpen(true);
  };

  const closeTagMergeModal = () => {
    setTagMergeModalOpen(false);
    setTagMerge(blankMerge);
  };

  const mergeTags = async () => {
    if (!tagMerge.from || !tagMerge.to || tagMerge.from === tagMerge.to) return;
    await mutate(`/api/tags/${tagMerge.from}/merge`, {
      method: "POST",
      body: JSON.stringify({ targetTagId: tagMerge.to })
    });
    closeTagMergeModal();
  };

  const openDeleteModal = () => {
    setDeleteConfirmed(false);
    setDeleteModalOpen(true);
  };

  const closeDeleteModal = () => {
    setDeleteModalOpen(false);
    setDeleteConfirmed(false);
  };

  const deleteAllData = async () => {
    if (!deleteConfirmed) return;
    await mutate("/api/clear", { method: "POST", body: JSON.stringify({}) });
    closeDeleteModal();
  };

  const seedSampleData = async () => {
    if (dataPresent) return;
    await mutate("/api/reset", { method: "POST", body: JSON.stringify({}) });
  };

  return (
    <div className="screen-grid two-column">
      <Panel title="Local Data">
        <div className="summary-lines">
          <div>
            <span>Mode</span>
            <strong>{health?.mode ?? "local"}</strong>
          </div>
          <div>
            <span>Data directory</span>
            <strong>{health?.dataDir ?? "loading"}</strong>
          </div>
          <div>
            <span>Last updated</span>
            <strong>{new Date(data.updatedAt).toLocaleString()}</strong>
          </div>
        </div>
      </Panel>

      <Panel title="Theme & privacy">
        <div className="form-grid">
          <Field label="Accent">
            <select
              value={data.settings.accent}
              onChange={(event) => mutate("/api/settings", { method: "PUT", body: JSON.stringify({ accent: event.target.value }) })}
            >
              <option value="teal">teal</option>
              <option value="amber">amber</option>
              <option value="magenta">magenta</option>
              <option value="blue">blue</option>
              <option value="green">green</option>
            </select>
          </Field>
          <label className="check-row">
            <input
              type="checkbox"
              checked={data.settings.passwordProtectionPlaceholder}
              onChange={(event) =>
                mutate("/api/settings", { method: "PUT", body: JSON.stringify({ passwordProtectionPlaceholder: event.target.checked }) })
              }
            />
            Password protection (placeholder)
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={data.settings.encryptionPlaceholder}
              onChange={(event) =>
                mutate("/api/settings", { method: "PUT", body: JSON.stringify({ encryptionPlaceholder: event.target.checked }) })
              }
            />
            Encryption (placeholder)
          </label>
          <StatusPill tone="good">No telemetry</StatusPill>
        </div>
      </Panel>

      <Panel
        title={`Categories (${data.categories.length})`}
        className="settings-management-panel"
        action={
          <div className="button-row settings-panel-actions">
            <button className="button primary" onClick={openAddCategory}>
              <Plus size={16} />
              Add Category
            </button>
            <button className="button" onClick={openCategoryMergeModal} disabled={data.categories.length < 2}>
              <GitMerge size={16} />
              Merge Categories
            </button>
          </div>
        }
      >
        <div className="table-wrap">
          <table data-responsive="true" className="settings-management-table settings-category-table">
            <colgroup>
              <col />
              <col className="settings-type-col" />
              <col className="settings-status-col" />
              <col className="settings-category-actions-col" />
            </colgroup>
            <thead>
              <tr>
                <th>Category</th>
                <th>Type</th>
                <th>Status</th>
                <th className="settings-actions-heading">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.categories.map((category) => (
                <tr key={category.id}>
                  <td data-label="Category">
                    <div className="settings-name-cell">
                      <span className="swatch" style={{ background: category.color }} />
                      <div>
                        <strong>{category.name}</strong>
                        <span className="muted">{category.icon || "No icon"}</span>
                      </div>
                    </div>
                  </td>
                  <td data-label="Type">{category.type}</td>
                  <td data-label="Status">
                    {category.archived ? <StatusPill>archived</StatusPill> : <StatusPill tone="good">active</StatusPill>}
                  </td>
                  <td className="actions-cell settings-table-actions">
                    <button
                      className="icon-button"
                      onClick={() => openEditCategory(category)}
                      title="Edit category"
                      aria-label={`Edit ${category.name}`}
                    >
                      <Pencil size={15} />
                    </button>
                    {!category.archived && (
                      <ConfirmButton
                        label="Archive category"
                        prompt={"Archive " + category.name + "? Existing entries keep their category."}
                        onConfirm={() => mutate("/api/categories/" + category.id, { method: "DELETE" })}
                      >
                        <Archive size={15} />
                      </ConfirmButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title={`Tags (${data.tags.length})`}
        className="settings-management-panel"
        action={
          <div className="button-row settings-panel-actions">
            <button className="button primary" onClick={openAddTag}>
              <Plus size={16} />
              Add Tag
            </button>
            <button className="button" onClick={openTagMergeModal} disabled={data.tags.length < 2}>
              <GitMerge size={16} />
              Merge Tags
            </button>
          </div>
        }
      >
        <div className="table-wrap">
          <table data-responsive="true" className="settings-management-table settings-tag-table">
            <colgroup>
              <col />
              <col className="settings-tag-actions-col" />
            </colgroup>
            <thead>
              <tr>
                <th>Tag</th>
                <th className="settings-actions-heading">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.tags.map((tag) => (
                <tr key={tag.id}>
                  <td data-label="Tag">
                    <div className="settings-name-cell">
                      <span className="swatch" style={{ background: tag.color ?? "#94a3b8" }} />
                      <div>
                        <strong>{tag.name}</strong>
                        <span className="muted">{tag.color ?? "#94a3b8"}</span>
                      </div>
                    </div>
                  </td>
                  <td className="actions-cell settings-table-actions">
                    <button className="button small ghost" onClick={() => openEditTag(tag)} title="Edit tag">
                      <Pencil size={15} />
                      Edit Tag
                    </button>
                    <ConfirmButton
                      label="Delete tag"
                      prompt={"Remove " + tag.name + " from all entries and recurring rules?"}
                      onConfirm={() => mutate("/api/tags/" + tag.id, { method: "DELETE" })}
                    >
                      <Trash2 size={15} />
                    </ConfirmButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <PayeeSettings data={data} mutate={mutate} />

      <Panel title="Data Management" className="span-2">
        {dataPresent ? (
          <div className="danger-zone">
            <div>
              <strong>Delete all data</strong>
              <span>
                Clear accounts, transactions, payees, transfers, budgets, categories, tags, recurring rules, and reconciliation records.
                Settings return to defaults.
              </span>
            </div>
            <button className="button danger" onClick={openDeleteModal}>
              <Trash2 size={16} />
              Delete All Data
            </button>
          </div>
        ) : (
          <div className="danger-zone">
            <div>
              <strong>Seed sample data</strong>
              <span>Add the starter accounts, categories, tags, budgets, transactions, and recurring rules.</span>
            </div>
            <AsyncButton className="button primary" onClick={seedSampleData}>
              <RotateCcw size={16} />
              Seed Sample Data
            </AsyncButton>
          </div>
        )}
      </Panel>

      {categoryModalOpen && (
        <Modal
          title={categoryDraft.id ? "Edit Category" : "Add Category"}
          onClose={closeCategoryModal}
          footer={
            <>
              <button className="button ghost" onClick={closeCategoryModal}>
                Cancel
              </button>
              <AsyncButton className="button primary" onClick={saveCategory} disabled={!categoryDraft.name?.trim()}>
                <Save size={16} />
                {categoryDraft.id ? "Save Category" : "Create Category"}
              </AsyncButton>
            </>
          }
        >
          <div className="form-grid settings-modal-form">
            <Field label="Name">
              <input
                value={categoryDraft.name ?? ""}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, name: event.target.value })}
              />
            </Field>
            <Field label="Type">
              <select
                value={categoryDraft.type ?? "general"}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, type: event.target.value as CategoryType })}
              >
                {categoryTypes.map((type) => (
                  <option value={type} key={type}>
                    {type}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Color">
              <input
                type="color"
                value={categoryDraft.color ?? "#22d3ee"}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, color: event.target.value })}
              />
            </Field>
            <Field label="Icon">
              <input
                value={categoryDraft.icon ?? ""}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, icon: event.target.value })}
              />
            </Field>
            <label className="check-row">
              <input
                type="checkbox"
                checked={Boolean(categoryDraft.archived)}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, archived: event.target.checked })}
              />
              Archived
            </label>
          </div>
        </Modal>
      )}

      {categoryMergeModalOpen && (
        <Modal
          title="Merge Categories"
          onClose={closeCategoryMergeModal}
          footer={
            <>
              <button className="button ghost" onClick={closeCategoryMergeModal}>
                Cancel
              </button>
              <AsyncButton
                className="button primary"
                onClick={mergeCategories}
                disabled={!categoryMerge.from || !categoryMerge.to || categoryMerge.from === categoryMerge.to}
              >
                <GitMerge size={16} />
                Merge Categories
              </AsyncButton>
            </>
          }
        >
          <div className="form-grid settings-modal-form">
            <Field label="Merge From">
              <select value={categoryMerge.from} onChange={(event) => setCategoryMerge({ ...categoryMerge, from: event.target.value })}>
                <option value="">Select category</option>
                {data.categories.map((category) => (
                  <option value={category.id} key={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Merge To">
              <select value={categoryMerge.to} onChange={(event) => setCategoryMerge({ ...categoryMerge, to: event.target.value })}>
                <option value="">Select category</option>
                {data.categories.map((category) => (
                  <option value={category.id} key={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </Field>
            <p className="settings-modal-note">
              Matching transactions, category budgets, and recurring rules move to the target category. The source category is archived.
            </p>
          </div>
        </Modal>
      )}

      {tagModalOpen && (
        <Modal
          title={tagDraft.id ? "Edit Tag" : "Add Tag"}
          onClose={closeTagModal}
          footer={
            <>
              <button className="button ghost" onClick={closeTagModal}>
                Cancel
              </button>
              <AsyncButton className="button primary" onClick={saveTag} disabled={!tagDraft.name?.trim()}>
                <Save size={16} />
                {tagDraft.id ? "Save Tag" : "Create Tag"}
              </AsyncButton>
            </>
          }
        >
          <div className="form-grid settings-modal-form">
            <Field label="Name">
              <input value={tagDraft.name ?? ""} onChange={(event) => setTagDraft({ ...tagDraft, name: event.target.value })} />
            </Field>
            <Field label="Color">
              <input
                type="color"
                value={tagDraft.color ?? "#94a3b8"}
                onChange={(event) => setTagDraft({ ...tagDraft, color: event.target.value })}
              />
            </Field>
          </div>
        </Modal>
      )}

      {tagMergeModalOpen && (
        <Modal
          title="Merge Tags"
          onClose={closeTagMergeModal}
          footer={
            <>
              <button className="button ghost" onClick={closeTagMergeModal}>
                Cancel
              </button>
              <AsyncButton
                className="button primary"
                onClick={mergeTags}
                disabled={!tagMerge.from || !tagMerge.to || tagMerge.from === tagMerge.to}
              >
                <GitMerge size={16} />
                Merge Tags
              </AsyncButton>
            </>
          }
        >
          <div className="form-grid settings-modal-form">
            <Field label="Merge From">
              <select value={tagMerge.from} onChange={(event) => setTagMerge({ ...tagMerge, from: event.target.value })}>
                <option value="">Select tag</option>
                {data.tags.map((tag) => (
                  <option value={tag.id} key={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Merge To">
              <select value={tagMerge.to} onChange={(event) => setTagMerge({ ...tagMerge, to: event.target.value })}>
                <option value="">Select tag</option>
                {data.tags.map((tag) => (
                  <option value={tag.id} key={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </Field>
            <p className="settings-modal-note">Assignments using the source tag move to the target tag. The source tag is deleted.</p>
          </div>
        </Modal>
      )}

      {deleteModalOpen && (
        <Modal
          title="Delete All Data"
          onClose={closeDeleteModal}
          footer={
            <>
              <button className="button ghost" onClick={closeDeleteModal}>
                Cancel
              </button>
              <AsyncButton className="button danger" onClick={deleteAllData} disabled={!deleteConfirmed}>
                <Trash2 size={16} />
                Delete All Data
              </AsyncButton>
            </>
          }
        >
          <div className="form-grid">
            <p className="settings-modal-note">
              This clears the local app data and leaves an empty data set. Use this when you want to remove the sample data and start from
              scratch.
            </p>
            <label className="check-row">
              <input type="checkbox" checked={deleteConfirmed} onChange={(event) => setDeleteConfirmed(event.target.checked)} />I understand
              this will delete all current app data.
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
};
