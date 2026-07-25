import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {EMOJI_GROUPS} from './emojiData.js';

const PANEL_WIDTH = 430;
const PANEL_HEIGHT = 540;
const PANEL_MAX_HEIGHT = 560;
const PANEL_MARGIN = 16;
const CARD_HEIGHT = 88;
const IMAGE_CARD_HEIGHT = 132;
const LIST_SPACING = 9;
const LIST_MAX_HEIGHT = 392;
const POINTER_OFFSET = 14;
const EMOJI_COLUMNS = 6;
const EMOJI_MAX_RESULTS = 420;

export class ClipboardPopup {
    constructor({history, emojiMaxResults, darkMode, previousWindow, onClose, onPaste, onDelete, onPin, onClear}) {
        this.history = [...history];
        this._emojiMaxResults = emojiMaxResults ?? EMOJI_MAX_RESULTS;
        this._darkMode = darkMode ?? false;
        this.previousWindow = previousWindow;
        this.selectedIndex = this.history.length > 0 ? 0 : -1;
        this.isOpen = false;

        this._onClose = onClose;
        this._onPaste = onPaste;
        this._onDelete = onDelete;
        this._onPin = onPin;
        this._onClear = onClear;
        this._stageCapturedEventId = 0;
        this._cards = [];
        this._emojiButtons = [];
        this._emojiVisibleItems = [];
        this._emojiCells = [];
        this._selectedEmojiIndex = -1;
        this._clearButton = null;
        this._closeButton = null;
        this._emojiSearchEntry = null;
        this._emojiResultsBox = null;
        this._emojiQuery = '';
        this._mode = 'clipboard';
        this._drag = null;
        this._tabUnderlines = new Map();

        this.actor = new St.BoxLayout({
            style_class: this._panelStyleClass(),
            vertical: true,
            reactive: true,
            can_focus: true,
            track_hover: true,
            width: PANEL_WIDTH,
            height: PANEL_HEIGHT,
        });

        this._build();
    }

    setDarkMode(darkMode) {
        this._darkMode = darkMode;
        this.actor?.set_style_class_name(this._panelStyleClass());
    }

    _panelStyleClass() {
        return `cliptoplasm-panel ${this._darkMode ? 'dark' : 'light'}`;
    }

    open() {
        if (this.isOpen)
            return;

        this._position();
        Main.layoutManager.addChrome(this.actor);

        this._stageCapturedEventId = global.stage.connect('captured-event', (_stage, event) => {
            return this._onCapturedEvent(event);
        });

        this.actor.grab_key_focus();
        this.isOpen = true;
    }

    destroy() {
        if (!this.actor)
            return;

        if (this._stageCapturedEventId) {
            global.stage.disconnect(this._stageCapturedEventId);
            this._stageCapturedEventId = 0;
        }

        this.actor.destroy();
        this.actor = null;
        this.isOpen = false;
    }

    setHistory(history) {
        this.history = [...history];

        if (this.history.length === 0)
            this.selectedIndex = -1;
        else if (this.selectedIndex < 0)
            this.selectedIndex = 0;
        else
            this.selectedIndex = Math.min(this.selectedIndex, this.history.length - 1);

        this._renderList();
    }

    _build() {
        this._windowControls = this._createWindowControls();
        this.actor.add_child(this._windowControls);
        this.actor.add_child(this._createCategoryRow());
        this.actor.add_child(this._createHeader());

        this._scrollView = new St.ScrollView({
            style_class: 'cliptoplasm-scroll-view',
            overlay_scrollbars: false,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            height: LIST_MAX_HEIGHT,
        });

        this._listBox = new St.BoxLayout({
            style_class: 'cliptoplasm-list',
            vertical: true,
        });
        this._scrollView.add_child(this._listBox);
        this.actor.add_child(this._scrollView);

        this._renderList();
    }

    _createWindowControls() {
        const row = new St.BoxLayout({
            style_class: 'cliptoplasm-window-controls',
            reactive: true,
            track_hover: true,
            x_expand: true,
        });

        row.add_child(new St.Widget({x_expand: true}));
        row.add_child(new St.Label({
            style_class: 'cliptoplasm-grabber',
            text: '-',
        }));
        row.add_child(new St.Widget({x_expand: true}));

        this._closeButton = new St.Button({
            style_class: 'cliptoplasm-close-button',
            label: '×',
            can_focus: true,
            reactive: true,
            x_align: Clutter.ActorAlign.END,
        });
        this._closeButton.connect('clicked', () => this._onClose());
        row.add_child(this._closeButton);

        row.connect('button-press-event', (_actor, event) => this._startDrag(event));
        row.connect('motion-event', (_actor, event) => this._dragPanel(event));
        row.connect('button-release-event', () => this._endDrag());

        return row;
    }

    _createCategoryRow() {
        const row = new St.BoxLayout({
            style_class: 'cliptoplasm-category-row',
            x_align: Clutter.ActorAlign.CENTER,
        });

        this._tabButtons = new Map();

        const categories = [
            ['📋', 'Clipboard history', 'clipboard'],
            ['☺', 'Emoji', 'emoji'],
        ];

        for (const [label, accessibleName, mode] of categories) {
            const item = new St.Button({
                style_class: 'cliptoplasm-category',
                can_focus: true,
                reactive: true,
                x_expand: false,
                accessible_name: accessibleName,
            });
            if (mode === this._mode)
                item.add_style_pseudo_class('selected');

            const tabContent = new St.BoxLayout({
                style_class: 'cliptoplasm-category-content',
                vertical: true,
                x_expand: true,
            });
            tabContent.add_child(new St.Label({
                style_class: 'cliptoplasm-category-label',
                text: label,
                y_align: Clutter.ActorAlign.CENTER,
                x_align: Clutter.ActorAlign.CENTER,
            }));
            const underline = new St.Widget({
                style_class: 'cliptoplasm-category-underline',
                visible: mode === this._mode,
                x_expand: true,
            });
            tabContent.add_child(underline);
            item.set_child(tabContent);

            item.connect('clicked', () => this._setMode(mode));
            this._tabButtons.set(mode, item);
            this._tabUnderlines.set(mode, underline);
            row.add_child(item);
        }

        return row;
    }

    _createHeader() {
        const row = new St.BoxLayout({
            style_class: 'cliptoplasm-header',
            x_expand: true,
        });

        this._title = new St.Label({
            style_class: 'cliptoplasm-title',
            text: 'Clipboard',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        row.add_child(this._title);

        this._clearButton = new St.Button({
            style_class: 'cliptoplasm-clear-button',
            label: 'Clear all',
            can_focus: true,
            reactive: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._clearButton.connect('clicked', () => this._onClear());
        row.add_child(this._clearButton);

        return row;
    }

    _renderList() {
        this._cards = [];
        this._emojiButtons = [];
        this._emojiVisibleItems = [];
        this._emojiCells = [];
        this._listBox.destroy_all_children();
        this._clearButton.visible = this._mode === 'clipboard';

        if (this._mode === 'emoji') {
            this._title.text = 'Emoji';
            this._scrollView.height = LIST_MAX_HEIGHT;
            this._listBox.add_child(this._createEmojiView());
            return;
        }

        this._title.text = 'Clipboard';

        if (this.history.length === 0) {
            this._scrollView.height = LIST_MAX_HEIGHT;
            this._listBox.add_child(this._createEmptyState());
            return;
        }

        this._scrollView.height = LIST_MAX_HEIGHT;

        this.history.forEach((entry, index) => {
            const card = this._createCard(entry, index);
            this._cards.push(card);
            this._listBox.add_child(card);
        });

        this._syncSelection();
    }

    _createCard(entry, index) {
        const card = new St.Button({
            style_class: `cliptoplasm-card ${entry.type === 'image' ? 'image' : 'text'}`,
            can_focus: true,
            reactive: true,
            track_hover: true,
            x_expand: true,
            y_align: Clutter.ActorAlign.START,
            y_expand: false,
            height: entry.type === 'image' ? IMAGE_CARD_HEIGHT : CARD_HEIGHT,
        });

        const content = new St.BoxLayout({
            style_class: 'cliptoplasm-card-content',
            vertical: true,
            x_expand: true,
            y_expand: false,
        });

        const topRow = new St.BoxLayout({x_expand: true});
        if (entry.type !== 'image') {
            topRow.add_child(new St.Label({
                style_class: 'cliptoplasm-card-preview',
                text: this._preview(entry),
                x_expand: true,
            }));
        } else {
            topRow.add_child(new St.Widget({x_expand: true}));
        }
        topRow.add_child(this._createCardAction({
            iconName: entry.pinned ? 'view-pin-symbolic' : 'view-pin-symbolic',
            styleClass: `cliptoplasm-card-action ${entry.pinned ? 'pinned' : ''}`,
            accessibleName: entry.pinned ? 'Unpin entry' : 'Pin entry',
            onClick: () => this._togglePin(index),
        }));
        topRow.add_child(this._createCardAction({
            iconName: 'user-trash-symbolic',
            styleClass: 'cliptoplasm-card-action',
            accessibleName: 'Remove entry',
            onClick: () => this._deleteEntry(index),
        }));

        const bottomRow = new St.BoxLayout({
            x_expand: true,
            y_expand: false,
        });
        if (entry.type === 'image') {
            const imagePreview = this._createImagePreview(entry);
            if (imagePreview)
                bottomRow.add_child(imagePreview);
            bottomRow.add_child(new St.Label({
                style_class: 'cliptoplasm-card-detail',
                text: entry.detail ?? 'Image',
                x_expand: true,
                y_align: Clutter.ActorAlign.END,
            }));
        } else {
            bottomRow.add_child(new St.Widget({x_expand: true}));
        }

        content.add_child(topRow);
        content.add_child(bottomRow);
        card.set_child(content);

        card.connect('clicked', () => {
            this.selectedIndex = index;
            this._syncSelection();
            this._pasteSelected();
        });

        card.connect('notify::hover', () => {
            if (card.hover) {
                this.selectedIndex = index;
                this._syncSelection();
            }
        });

        return card;
    }

    _createCardAction({iconName, styleClass, accessibleName, onClick}) {
        const button = new St.Button({
            style_class: styleClass,
            can_focus: true,
            reactive: true,
            track_hover: true,
            accessible_name: accessibleName,
        });
        button.set_child(new St.Icon({
            icon_name: iconName,
            icon_size: 16,
        }));
        button.connect('clicked', onClick);
        return button;
    }

    _createEmptyState() {
        const box = new St.BoxLayout({
            style_class: 'cliptoplasm-empty-state',
            vertical: true,
            x_expand: true,
        });

        box.add_child(new St.Label({
            style_class: 'cliptoplasm-empty-title',
            text: 'Clipboard is empty',
            x_align: Clutter.ActorAlign.CENTER,
        }));
        box.add_child(new St.Label({
            style_class: 'cliptoplasm-empty-subtitle',
            text: 'Copy text to see it here.',
            x_align: Clutter.ActorAlign.CENTER,
        }));

        return box;
    }

    _createEmojiView() {
        const view = new St.BoxLayout({
            style_class: 'cliptoplasm-emoji-view',
            vertical: true,
            x_expand: true,
        });

        this._emojiSearchEntry = new St.Entry({
            style_class: 'cliptoplasm-emoji-search',
            hint_text: 'Search emojis',
            text: this._emojiQuery,
            can_focus: true,
            width: 320,
            x_expand: false,
        });
        this._emojiSearchEntry.clutter_text.connect('text-changed', entry => {
            this._emojiQuery = entry.get_text().trim().toLowerCase();
            this._selectedEmojiIndex = -1;
            this._renderEmojiResults();
        });
        view.add_child(this._emojiSearchEntry);

        this._emojiResultsBox = new St.BoxLayout({
            style_class: 'cliptoplasm-emoji-results',
            vertical: true,
            x_expand: true,
        });
        view.add_child(this._emojiResultsBox);
        this._renderEmojiResults();

        return view;
    }

    _renderEmojiResults() {
        if (!this._emojiResultsBox)
            return;

        this._emojiButtons = [];
        this._emojiVisibleItems = [];
        this._emojiCells = [];
        this._emojiResultsBox.destroy_all_children();

        const groups = this._filteredEmojiGroups();
        if (groups.length === 0) {
            this._emojiResultsBox.add_child(new St.Label({
                style_class: 'cliptoplasm-emoji-empty',
                text: 'No emojis found',
                x_align: Clutter.ActorAlign.CENTER,
            }));
            return;
        }

        let visualRow = 0;
        for (const group of groups) {
            this._emojiResultsBox.add_child(new St.Label({
                style_class: 'cliptoplasm-emoji-group-title',
                text: group.name,
            }));

            const grid = new St.BoxLayout({
                style_class: 'cliptoplasm-emoji-grid',
                vertical: true,
                x_expand: true,
            });

            for (let rowIndex = 0; rowIndex < group.items.length; rowIndex += EMOJI_COLUMNS) {
                const row = new St.BoxLayout({
                    style_class: 'cliptoplasm-emoji-row',
                    x_expand: true,
                });

                const rowItems = group.items.slice(rowIndex, rowIndex + EMOJI_COLUMNS);
                for (let column = 0; column < rowItems.length; column++) {
                    const item = rowItems[column];
                    const button = new St.Button({
                        style_class: 'cliptoplasm-emoji-button',
                        label: item.emoji,
                        can_focus: true,
                        reactive: true,
                        track_hover: true,
                        accessible_name: item.name,
                    });
                    button.connect('clicked', () => this._onPaste({
                        type: 'text',
                        id: `emoji:${item.emoji}`,
                        text: item.emoji,
                        preview: item.emoji,
                    }));
                    button.connect('notify::hover', () => {
                        if (!button.hover)
                            return;

                        this._selectedEmojiIndex = this._emojiButtons.indexOf(button);
                        this._syncEmojiSelection();
                    });
                    row.add_child(button);
                    this._emojiVisibleItems.push(item);
                    this._emojiButtons.push(button);
                    this._emojiCells.push({
                        button,
                        column,
                        item,
                        row: visualRow,
                    });
                }

                grid.add_child(row);
                visualRow++;
            }

            this._emojiResultsBox.add_child(grid);
        }

        if (this._emojiButtons.length > 0) {
            this._selectedEmojiIndex = Math.max(
                0,
                Math.min(this._selectedEmojiIndex, this._emojiButtons.length - 1));
            this._syncEmojiSelection();
        }
    }

    _filteredEmojiGroups() {
        const query = this._emojiQuery;
        let remaining = this._emojiMaxResults;

        return EMOJI_GROUPS
            .map(group => {
                if (remaining <= 0)
                    return null;

                const items = query
                    ? group.items.filter(item => item.search.includes(query))
                    : group.items;
                const limitedItems = items.slice(0, remaining);
                remaining -= limitedItems.length;

                if (limitedItems.length === 0)
                    return null;

                return {
                    name: group.name,
                    items: limitedItems,
                };
            })
            .filter(group => group !== null);
    }

    _onKeyPress(event) {
        const symbol = event.get_key_symbol();
        const state = event.get_state();
        const keyFocus = global.stage.key_focus;
        const searchFocused = keyFocus === this._emojiSearchEntry?.clutter_text;

        if (symbol === Clutter.KEY_Tab) {
            const direction = (state & Clutter.ModifierType.SHIFT_MASK) ? -1 : 1;
            this._moveKeyboardSelection(direction);
            return Clutter.EVENT_STOP;
        }

        if ((state & Clutter.ModifierType.CONTROL_MASK) &&
            (symbol === Clutter.KEY_1 || symbol === Clutter.KEY_2))
            return Clutter.EVENT_STOP;

        if (this._mode === 'emoji' && (state & Clutter.ModifierType.CONTROL_MASK)) {
            if (symbol === Clutter.KEY_Down || symbol === Clutter.KEY_j) {
                this._moveEmojiVertically(1);
                return Clutter.EVENT_STOP;
            }

            if (symbol === Clutter.KEY_Up || symbol === Clutter.KEY_k) {
                this._moveEmojiVertically(-1);
                return Clutter.EVENT_STOP;
            }

            if (symbol === Clutter.KEY_Right || symbol === Clutter.KEY_l) {
                this._moveEmojiSelection(1);
                return Clutter.EVENT_STOP;
            }

            if (symbol === Clutter.KEY_Left || symbol === Clutter.KEY_h) {
                this._moveEmojiSelection(-1);
                return Clutter.EVENT_STOP;
            }
        }

        if (searchFocused && symbol !== Clutter.KEY_Escape &&
            symbol !== Clutter.KEY_Return &&
            symbol !== Clutter.KEY_KP_Enter)
            return Clutter.EVENT_PROPAGATE;

        if (symbol === Clutter.KEY_Escape) {
            this._onClose();
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Down) {
            if (this._mode === 'emoji') {
                this._moveEmojiVertically(1);
                return Clutter.EVENT_STOP;
            }
            this._moveSelection(1);
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Up) {
            if (this._mode === 'emoji') {
                this._moveEmojiVertically(-1);
                return Clutter.EVENT_STOP;
            }
            this._moveSelection(-1);
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Right && this._mode === 'emoji') {
            this._moveEmojiSelection(1);
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Left && this._mode === 'emoji') {
            this._moveEmojiSelection(-1);
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter) {
            if (this._mode === 'emoji') {
                this._pasteSelectedEmoji();
                return Clutter.EVENT_STOP;
            }
            this._pasteSelected();
            return Clutter.EVENT_STOP;
        }

        if (this._mode === 'clipboard' && (symbol === Clutter.KEY_Delete || symbol === Clutter.KEY_BackSpace)) {
            this._deleteSelected();
            return Clutter.EVENT_STOP;
        }

        if (this._mode === 'clipboard' && (state & Clutter.ModifierType.CONTROL_MASK) && symbol === Clutter.KEY_l) {
            this._onClear();
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _moveKeyboardSelection(direction) {
        if (this._mode === 'emoji') {
            const keyFocus = global.stage.key_focus;
            if (keyFocus === this._emojiSearchEntry?.clutter_text) {
                this._moveEmojiSelection(direction > 0 ? 0 : this._emojiButtons.length - 1);
                this.actor.grab_key_focus();
                return;
            }

            this._moveEmojiSelection(direction);
            return;
        }

        return;
    }

    _onCapturedEvent(event) {
        const eventType = event.type();

        if (eventType === Clutter.EventType.KEY_PRESS)
            return this._onKeyPress(event);

        if (eventType !== Clutter.EventType.BUTTON_PRESS)
            return Clutter.EVENT_PROPAGATE;

        const [stageX, stageY] = event.get_coords();

        if (!this._actorContainsPoint(this.actor, stageX, stageY)) {
            this._onClose();
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _moveSelection(delta) {
        if (this.history.length === 0)
            return;

        this.selectedIndex = Math.max(
            0,
            Math.min(this.history.length - 1, this.selectedIndex + delta));
        this._syncSelection();
        this._scrollSelectedIntoView();
    }

    _deleteSelected() {
        if (this.selectedIndex < 0)
            return;

        this._deleteEntry(this.selectedIndex);
    }

    _deleteEntry(index) {
        if (index < 0)
            return;

        this.selectedIndex = Math.min(index, Math.max(0, this.history.length - 2));
        this._onDelete(index);
    }

    _togglePin(index) {
        if (index < 0)
            return;

        this.selectedIndex = index;
        this._onPin(index);
    }

    _pasteSelected() {
        if (this._mode !== 'clipboard' || this.selectedIndex < 0)
            return;

        this._onPaste(this.history[this.selectedIndex]);
    }

    _moveEmojiSelection(delta) {
        if (this._emojiButtons.length === 0)
            return;

        if (delta === 0)
            this._selectedEmojiIndex = 0;
        else
            this._selectedEmojiIndex = Math.max(
                0,
                Math.min(this._emojiButtons.length - 1, this._selectedEmojiIndex + delta));

        this._syncEmojiSelection();
        this._scrollEmojiIntoView();
    }

    _moveEmojiVertically(direction) {
        if (this._emojiCells.length === 0)
            return;

        const currentCell = this._emojiCells[this._selectedEmojiIndex] ?? this._emojiCells[0];
        const targetRow = currentCell.row + direction;
        const candidates = this._emojiCells.filter(cell => cell.row === targetRow);
        if (candidates.length === 0)
            return;

        const target = candidates.reduce((best, cell) => {
            const bestDistance = Math.abs(best.column - currentCell.column);
            const distance = Math.abs(cell.column - currentCell.column);
            return distance < bestDistance ? cell : best;
        }, candidates[0]);

        this._selectedEmojiIndex = this._emojiCells.indexOf(target);
        this._syncEmojiSelection();
        this._scrollEmojiIntoView();
    }

    _pasteSelectedEmoji() {
        const item = this._emojiVisibleItems[this._selectedEmojiIndex];
        if (!item)
            return;

        this._onPaste({
            type: 'text',
            id: `emoji:${item.emoji}`,
            text: item.emoji,
            preview: item.emoji,
        });
    }

    _syncSelection() {
        this._cards.forEach((card, index) => {
            if (index === this.selectedIndex)
                card.add_style_pseudo_class('selected');
            else
                card.remove_style_pseudo_class('selected');
        });
    }

    _syncEmojiSelection() {
        this._emojiButtons.forEach((button, index) => {
            if (index === this._selectedEmojiIndex)
                button.add_style_pseudo_class('selected');
            else
                button.remove_style_pseudo_class('selected');
        });
    }

    _scrollSelectedIntoView() {
        const card = this._cards[this.selectedIndex];
        if (!card)
            return;

        const adjustment = this._scrollAdjustment();
        if (!adjustment)
            return;
        let cardTop = 0;
        for (let index = 0; index < this.selectedIndex; index++) {
            const entry = this.history[index];
            cardTop += (entry.type === 'image' ? IMAGE_CARD_HEIGHT : CARD_HEIGHT) + LIST_SPACING;
        }

        const cardHeight = this.history[this.selectedIndex]?.type === 'image' ? IMAGE_CARD_HEIGHT : CARD_HEIGHT;
        const cardBottom = cardTop + cardHeight;
        const viewTop = adjustment.value;
        const viewHeight = adjustment.page_size || this._scrollView.height;
        const viewBottom = viewTop + viewHeight;

        if (cardTop < viewTop)
            adjustment.value = Math.max(adjustment.lower, cardTop);
        else if (cardBottom > viewBottom)
            adjustment.value = Math.min(adjustment.upper, cardBottom - viewHeight);
    }

    _scrollEmojiIntoView() {
        const button = this._emojiButtons[this._selectedEmojiIndex];
        if (!button)
            return;

        const adjustment = this._scrollAdjustment();
        if (!adjustment)
            return;
        const [, buttonY] = button.get_transformed_position();
        const [, viewY] = this._scrollView.get_transformed_position();
        const buttonBottom = buttonY + button.height;
        const viewHeight = adjustment.page_size || this._scrollView.height;
        const viewBottom = viewY + viewHeight;

        if (buttonY < viewY)
            adjustment.value = Math.max(adjustment.lower, adjustment.value - (viewY - buttonY));
        else if (buttonBottom > viewBottom)
            adjustment.value = Math.min(adjustment.upper, adjustment.value + (buttonBottom - viewBottom));
    }

    _scrollAdjustment() {
        return this._scrollView.get_vadjustment?.() ??
            this._scrollView.vadjustment ??
            this._scrollView.vscroll?.adjustment ??
            this._scrollView.get_vscroll_bar?.()?.adjustment ??
            this._scrollView.vscrollbar?.adjustment ??
            null;
    }

    _createImagePreview(entry) {
        if (!entry.filePath)
            return new St.Icon({
                style_class: 'cliptoplasm-card-image-icon',
                icon_name: 'image-x-generic-symbolic',
                icon_size: 44,
                y_align: Clutter.ActorAlign.END,
            });

        return new St.Icon({
            style_class: 'cliptoplasm-card-image-preview',
            gicon: Gio.FileIcon.new(Gio.File.new_for_path(entry.filePath)),
            icon_size: 72,
            y_align: Clutter.ActorAlign.END,
        });
    }

    _preview(entry) {
        if (entry.type === 'image')
            return entry.preview ?? 'Image';

        return entry.text.replace(/\s+/g, ' ').slice(0, 220);
    }

    _setMode(mode) {
        if (this._mode === mode)
            return;

        this._mode = mode;
        for (const [tabMode, button] of this._tabButtons) {
            if (tabMode === mode)
                button.add_style_pseudo_class('selected');
            else
                button.remove_style_pseudo_class('selected');
        }
        for (const [tabMode, underline] of this._tabUnderlines)
            underline.visible = tabMode === mode;
        this._renderList();

        if (this._mode === 'emoji') {
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._emojiSearchEntry?.grab_key_focus();
                return GLib.SOURCE_REMOVE;
            });
        } else {
            this.actor.grab_key_focus();
        }
    }

    _position() {
        const [pointerX, pointerY] = global.get_pointer();
        let [x, y] = this._focusedWindowPosition();

        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            if (Number.isFinite(pointerX) && Number.isFinite(pointerY) && !(pointerX === 0 && pointerY === 0)) {
                x = pointerX + POINTER_OFFSET;
                y = pointerY + POINTER_OFFSET;
            } else {
                [x, y] = this._screenCenterPosition();
            }
        }

        const monitor = this._monitorForPoint(x, y);
        const [, naturalHeight] = this.actor.get_preferred_height(PANEL_WIDTH);
        const height = Math.min(PANEL_MAX_HEIGHT, Math.max(PANEL_HEIGHT, naturalHeight));

        x = Math.round(Math.max(
            monitor.x + PANEL_MARGIN,
            Math.min(x, monitor.x + monitor.width - PANEL_WIDTH - PANEL_MARGIN)));
        y = Math.round(Math.max(
            monitor.y + PANEL_MARGIN,
            Math.min(y, monitor.y + monitor.height - height - PANEL_MARGIN)));

        this.actor.set_position(x, y);
    }

    _focusedWindowPosition() {
        const rect = this.previousWindow?.get_frame_rect?.();
        if (rect) {
            return [
                rect.x + Math.round(rect.width / 2 - PANEL_WIDTH / 2),
                rect.y + Math.round(rect.height / 2 - PANEL_MAX_HEIGHT / 2),
            ];
        }

        return [NaN, NaN];
    }

    _screenCenterPosition() {
        const [pointerX, pointerY] = global.get_pointer();
        const monitor = this._monitorForPoint(pointerX, pointerY);
        return [
            monitor.x + Math.round((monitor.width - PANEL_WIDTH) / 2),
            monitor.y + Math.round((monitor.height - PANEL_MAX_HEIGHT) / 2),
        ];
    }

    _monitorForPoint(x, y) {
        return Main.layoutManager.monitors.find(monitor => {
            return x >= monitor.x &&
                x < monitor.x + monitor.width &&
                y >= monitor.y &&
                y < monitor.y + monitor.height;
        }) ?? Main.layoutManager.primaryMonitor;
    }

    _actorContainsPoint(actor, stageX, stageY) {
        if (!actor)
            return false;

        const [actorX, actorY] = actor.get_transformed_position();
        const width = actor.width;
        const height = actor.height;

        return stageX >= actorX &&
            stageX <= actorX + width &&
            stageY >= actorY &&
            stageY <= actorY + height;
    }

    _startDrag(event) {
        const [stageX, stageY] = event.get_coords();

        if (this._actorContainsPoint(this._closeButton, stageX, stageY))
            return Clutter.EVENT_PROPAGATE;

        const [actorX, actorY] = this.actor.get_position();
        this._drag = {
            offsetX: stageX - actorX,
            offsetY: stageY - actorY,
        };
        return Clutter.EVENT_STOP;
    }

    _dragPanel(event) {
        if (!this._drag)
            return Clutter.EVENT_PROPAGATE;

        const [stageX, stageY] = event.get_coords();
        const monitor = this._monitorForPoint(stageX, stageY);
        const [, naturalHeight] = this.actor.get_preferred_height(PANEL_WIDTH);
        const height = Math.min(PANEL_MAX_HEIGHT, naturalHeight);

        const x = Math.round(Math.max(
            monitor.x + PANEL_MARGIN,
            Math.min(stageX - this._drag.offsetX, monitor.x + monitor.width - PANEL_WIDTH - PANEL_MARGIN)));
        const y = Math.round(Math.max(
            monitor.y + PANEL_MARGIN,
            Math.min(stageY - this._drag.offsetY, monitor.y + monitor.height - height - PANEL_MARGIN)));

        this.actor.set_position(x, y);
        return Clutter.EVENT_STOP;
    }

    _endDrag() {
        this._drag = null;
        return Clutter.EVENT_STOP;
    }
}
