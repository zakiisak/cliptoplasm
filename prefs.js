import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class CliptoplasmPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({
            title: 'Cliptoplasm',
            icon_name: 'edit-paste-symbolic',
        });

        const group = new Adw.PreferencesGroup({
            title: 'Clipboard History',
            description: 'Cliptoplasm keeps unique clipboard entries in memory for this Shell session.',
        });

        group.add(new Adw.ActionRow({
            title: 'Shortcut',
            subtitle: 'Super+V opens the popup.',
        }));

        const historyLimitRow = new Adw.SpinRow({
            title: 'History Count',
            subtitle: 'Maximum entries kept in memory.',
            adjustment: new Gtk.Adjustment({
                lower: 1,
                upper: 100,
                step_increment: 1,
                page_increment: 10,
            }),
        });
        settings.bind('history-limit', historyLimitRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(historyLimitRow);

        const trackImagesRow = new Adw.SwitchRow({
            title: 'Track Images',
            subtitle: 'Cache image clipboard entries for previews and paste.',
        });
        settings.bind('track-images', trackImagesRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(trackImagesRow);

        const emojiGroup = new Adw.PreferencesGroup({
            title: 'Emoji',
        });

        const emojiMaxResultsRow = new Adw.SpinRow({
            title: 'Emoji Result Count',
            subtitle: 'Maximum emoji buttons rendered in the picker.',
            adjustment: new Gtk.Adjustment({
                lower: 50,
                upper: 1000,
                step_increment: 10,
                page_increment: 50,
            }),
        });
        settings.bind('emoji-max-results', emojiMaxResultsRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        emojiGroup.add(emojiMaxResultsRow);

        page.add(group);
        page.add(emojiGroup);
        window.add(page);
    }
}
