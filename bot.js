// ==========================================
//   بوت ديسكورد عربي متكامل - NajmBot
//   الإصدار: 1.0.0
// ==========================================

const { Client, GatewayIntentBits, Partials, EmbedBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle,
  PermissionFlagsBits, ChannelType, SlashCommandBuilder, REST, Routes,
  Collection, Events, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  AttachmentBuilder } = require('discord.js');

const fs = require('fs');
const path = require('path');

// ─── إعدادات البوت ───────────────────────────────────────────────
const config = {
  token: 'MTUwMzkxMjU5ODU2MTc1NTI5OA.GLmWWw.RCQorNWq0fF_hhSE532mwd7q5pg9vXTApdbAOk'',
  clientId: '1503912598561755298',
  prefix: '!',
  color: '#5865F2',
  errorColor: '#ED4245',
  successColor: '#57F287',
  warningColor: '#FEE75C',
  logChannel: 'سجل-البوت',
  welcomeChannel: 'ترحيب',
  ticketCategory: 'التذاكر',
  muteRole: 'مكتوم',
  modRole: 'مشرف',
  adminRole: 'مدير',
};

// ─── قاعدة البيانات (ملفات JSON) ───────────────────────────────
const DB_DIR = './database';
if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR);

function loadDB(name) {
  const file = path.join(DB_DIR, `${name}.json`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, '{}');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function saveDB(name, data) {
  const file = path.join(DB_DIR, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

// ─── إنشاء العميل ───────────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.DirectMessages,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction],
});

client.commands = new Collection();
client.cooldowns = new Collection();

// ══════════════════════════════════════════════════════════════════
//  🟣 نظام اللفلات (XP & Levels)
// ══════════════════════════════════════════════════════════════════
const XP_PER_MESSAGE = { min: 15, max: 25 };
const XP_COOLDOWN = 60_000; // مرة كل دقيقة
const xpCooldowns = new Map();

function getLevelXP(level) {
  return 5 * level * level + 50 * level + 100;
}

function getTotalXP(level) {
  let total = 0;
  for (let i = 0; i < level; i++) total += getLevelXP(i);
  return total;
}

function getLevelFromXP(xp) {
  let level = 0;
  while (xp >= getLevelXP(level)) {
    xp -= getLevelXP(level);
    level++;
  }
  return { level, currentXP: xp, requiredXP: getLevelXP(level) };
}

function addXP(guildId, userId, amount) {
  const db = loadDB('levels');
  if (!db[guildId]) db[guildId] = {};
  if (!db[guildId][userId]) db[guildId][userId] = { xp: 0, messages: 0 };
  db[guildId][userId].xp += amount;
  db[guildId][userId].messages = (db[guildId][userId].messages || 0) + 1;
  saveDB('levels', db);
  return db[guildId][userId].xp;
}

function getLeaderboard(guildId, limit = 10) {
  const db = loadDB('levels');
  if (!db[guildId]) return [];
  return Object.entries(db[guildId])
    .sort(([, a], [, b]) => b.xp - a.xp)
    .slice(0, limit);
}

// ══════════════════════════════════════════════════════════════════
//  🎫 نظام التذاكر
// ══════════════════════════════════════════════════════════════════
async function createTicket(interaction, type = 'عام') {
  const guild = interaction.guild;
  const user = interaction.user;
  const db = loadDB('tickets');
  if (!db[guild.id]) db[guild.id] = { count: 0, tickets: {} };

  // تحقق إذا عنده تذكرة مفتوحة
  const existing = Object.values(db[guild.id].tickets).find(
    t => t.userId === user.id && t.status === 'open'
  );
  if (existing) {
    return interaction.reply({
      content: `❌ عندك تذكرة مفتوحة بالفعل: <#${existing.channelId}>`,
      ephemeral: true,
    });
  }

  db[guild.id].count++;
  const ticketNum = db[guild.id].count;
  const ticketName = `تذكرة-${ticketNum}`;

  // البحث عن category التذاكر
  let category = guild.channels.cache.find(
    c => c.name === config.ticketCategory && c.type === ChannelType.GuildCategory
  );

  const channel = await guild.channels.create({
    name: ticketName,
    type: ChannelType.GuildText,
    parent: category?.id,
    permissionOverwrites: [
      { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      ...getStaffRoles(guild).map(r => ({
        id: r.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageMessages],
      })),
    ],
  });

  db[guild.id].tickets[channel.id] = {
    channelId: channel.id,
    userId: user.id,
    type,
    status: 'open',
    number: ticketNum,
    createdAt: Date.now(),
  };
  saveDB('tickets', db);

  const embed = new EmbedBuilder()
    .setTitle(`🎫 تذكرة #${ticketNum} - ${type}`)
    .setDescription(`مرحباً ${user}! شكراً لتواصلك معنا.\nسيقوم أحد المشرفين بمساعدتك قريباً.\n\n📝 **نوع الطلب:** ${type}`)
    .setColor(config.color)
    .setFooter({ text: `${user.tag}`, iconURL: user.displayAvatarURL() })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('close_ticket').setLabel('🔒 إغلاق التذكرة').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('claim_ticket').setLabel('✋ استلام التذكرة').setStyle(ButtonStyle.Success),
  );

  await channel.send({ content: `${user} | <@&${getStaffRoles(guild)[0]?.id ?? ''}>`, embeds: [embed], components: [row] });
  await interaction.reply({ content: `✅ تم إنشاء تذكرتك: ${channel}`, ephemeral: true });
}

async function closeTicket(interaction) {
  const channel = interaction.channel;
  const db = loadDB('tickets');
  const guildTickets = Object.values(db[interaction.guild.id]?.tickets ?? {});
  const ticket = guildTickets.find(t => t.channelId === channel.id);

  if (!ticket) return interaction.reply({ content: '❌ هذا ليس قناة تذكرة!', ephemeral: true });

  const embed = new EmbedBuilder()
    .setTitle('🔒 تم إغلاق التذكرة')
    .setDescription(`تم الإغلاق بواسطة ${interaction.user}`)
    .setColor(config.errorColor)
    .setTimestamp();

  await interaction.reply({ embeds: [embed] });

  // تسجيل وحذف
  ticket.status = 'closed';
  ticket.closedBy = interaction.user.id;
  ticket.closedAt = Date.now();
  saveDB('tickets', db);

  setTimeout(() => channel.delete().catch(() => {}), 5000);
}

function getStaffRoles(guild) {
  return guild.roles.cache.filter(r =>
    [config.modRole, config.adminRole].includes(r.name)
  ).values();
}

// ══════════════════════════════════════════════════════════════════
//  🛡️ نظام الحماية (Anti-Spam, Anti-Raid, Anti-Links)
// ══════════════════════════════════════════════════════════════════
const spamMap = new Map();
const antiRaidJoins = [];

async function checkSpam(message) {
  const key = `${message.guild.id}-${message.author.id}`;
  const now = Date.now();
  if (!spamMap.has(key)) spamMap.set(key, []);
  const timestamps = spamMap.get(key).filter(t => now - t < 5000);
  timestamps.push(now);
  spamMap.set(key, timestamps);

  if (timestamps.length >= 5) {
    await message.delete().catch(() => {});
    await muteUser(message.guild, message.author.id, '🤖 اكتشاف سبام تلقائي', 300_000);
    const warn = await message.channel.send(
      `⚠️ ${message.author} تم كتمك لمدة 5 دقائق بسبب الإرسال السريع!`
    );
    setTimeout(() => warn.delete().catch(() => {}), 5000);
    return true;
  }
  return false;
}

function checkLinks(message) {
  const linkRegex = /https?:\/\/[^\s]+/gi;
  const inviteRegex = /discord\.(gg|com\/invite)\/[a-zA-Z0-9]+/gi;
  const settings = loadDB('settings');
  const guildSettings = settings[message.guild.id] || {};

  if (guildSettings.antiLinks && linkRegex.test(message.content)) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      message.delete().catch(() => {});
      message.channel.send(`❌ ${message.author} الروابط ممنوعة هنا!`)
        .then(m => setTimeout(() => m.delete().catch(() => {}), 3000));
      return true;
    }
  }
  if (guildSettings.antiInvites && inviteRegex.test(message.content)) {
    if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      message.delete().catch(() => {});
      message.channel.send(`❌ ${message.author} دعوات السيرفرات ممنوعة!`)
        .then(m => setTimeout(() => m.delete().catch(() => {}), 3000));
      return true;
    }
  }
  return false;
}

async function checkRaid(guild, member) {
  const now = Date.now();
  antiRaidJoins.push(now);
  const recent = antiRaidJoins.filter(t => now - t < 10_000);
  if (recent.length >= 10) {
    // تفعيل وضع الـ lockdown
    await setLockdown(guild, true);
    logAction(guild, '🚨 مكافحة الريد', `تم اكتشاف انضمام ${recent.length} مستخدمين في 10 ثوانٍ! تم تفعيل الـ Lockdown`, config.errorColor);
    setTimeout(() => setLockdown(guild, false), 300_000);
  }
}

async function setLockdown(guild, enable) {
  const everyone = guild.roles.everyone;
  await everyone.setPermissions(
    enable
      ? everyone.permissions.remove(PermissionFlagsBits.SendMessages)
      : everyone.permissions.add(PermissionFlagsBits.SendMessages)
  ).catch(() => {});

  const logCh = guild.channels.cache.find(c => c.name === config.logChannel);
  if (logCh) {
    logCh.send({
      embeds: [new EmbedBuilder()
        .setTitle(enable ? '🔴 تم تفعيل Lockdown' : '🟢 تم إلغاء Lockdown')
        .setColor(enable ? config.errorColor : config.successColor)
        .setTimestamp()],
    });
  }
}

// ══════════════════════════════════════════════════════════════════
//  🔨 نظام الإدارة (Ban, Kick, Mute, Warn)
// ══════════════════════════════════════════════════════════════════
async function banUser(guild, targetId, reason, moderator) {
  await guild.members.ban(targetId, { reason, deleteMessageSeconds: 86400 });
  logAction(guild, '🔨 بان', `**العضو:** <@${targetId}>\n**السبب:** ${reason}\n**المشرف:** ${moderator}`, config.errorColor);
  saveWarning(guild.id, targetId, 'ban', reason, moderator.id);
}

async function kickUser(guild, member, reason, moderator) {
  await member.kick(reason);
  logAction(guild, '👢 طرد', `**العضو:** ${member.user.tag}\n**السبب:** ${reason}\n**المشرف:** ${moderator}`, config.warningColor);
  saveWarning(guild.id, member.id, 'kick', reason, moderator.id);
}

async function muteUser(guild, userId, reason, duration = null) {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return;

  // استخدام Timeout المدمج
  if (duration) {
    await member.timeout(duration, reason).catch(() => {});
  }

  let muteRole = guild.roles.cache.find(r => r.name === config.muteRole);
  if (!muteRole) {
    muteRole = await guild.roles.create({ name: config.muteRole, color: '#808080' });
    guild.channels.cache.forEach(ch => {
      ch.permissionOverwrites.create(muteRole, { SendMessages: false }).catch(() => {});
    });
  }
  await member.roles.add(muteRole).catch(() => {});

  if (duration) {
    setTimeout(async () => {
      await member.roles.remove(muteRole).catch(() => {});
    }, duration);
  }

  logAction(guild, '🔇 كتم', `**العضو:** ${member.user.tag}\n**السبب:** ${reason}\n**المدة:** ${duration ? `${duration / 60000} دقيقة` : 'دائم'}`, config.warningColor);
}

async function unmuteUser(guild, userId, moderator) {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return;
  await member.timeout(null).catch(() => {});
  const muteRole = guild.roles.cache.find(r => r.name === config.muteRole);
  if (muteRole) await member.roles.remove(muteRole).catch(() => {});
  logAction(guild, '🔊 رفع الكتم', `**العضو:** ${member.user.tag}\n**المشرف:** ${moderator}`, config.successColor);
}

function saveWarning(guildId, userId, type, reason, modId) {
  const db = loadDB('warnings');
  if (!db[guildId]) db[guildId] = {};
  if (!db[guildId][userId]) db[guildId][userId] = [];
  db[guildId][userId].push({ type, reason, modId, timestamp: Date.now() });
  saveDB('warnings', db);
  return db[guildId][userId].length;
}

function getWarnings(guildId, userId) {
  const db = loadDB('warnings');
  return db[guildId]?.[userId] || [];
}

async function logAction(guild, title, description, color) {
  const logCh = guild.channels.cache.find(c => c.name === config.logChannel);
  if (!logCh) return;
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(description)
    .setColor(color || config.color)
    .setTimestamp();
  logCh.send({ embeds: [embed] }).catch(() => {});
}

// ══════════════════════════════════════════════════════════════════
//  👋 نظام الترحيب
// ══════════════════════════════════════════════════════════════════
async function sendWelcome(member) {
  const guild = member.guild;
  const settings = loadDB('settings');
  const guildSettings = settings[guild.id] || {};

  const welcomeChannelName = guildSettings.welcomeChannel || config.welcomeChannel;
  const channel = guild.channels.cache.find(c => c.name === welcomeChannelName);
  if (!channel) return;

  const welcomeMsg = guildSettings.welcomeMessage ||
    `مرحباً {user} في سيرفر **{server}**!\nأنت العضو رقم **{count}** 🎉`;

  const text = welcomeMsg
    .replace('{user}', member.toString())
    .replace('{server}', guild.name)
    .replace('{count}', guild.memberCount);

  const embed = new EmbedBuilder()
    .setTitle('👋 أهلاً وسهلاً!')
    .setDescription(text)
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setColor(config.color)
    .setTimestamp()
    .setFooter({ text: guild.name, iconURL: guild.iconURL() });

  await channel.send({ embeds: [embed] });

  // دور الترحيب التلقائي
  if (guildSettings.autoRole) {
    const autoRole = guild.roles.cache.find(r => r.name === guildSettings.autoRole || r.id === guildSettings.autoRole);
    if (autoRole) await member.roles.add(autoRole).catch(() => {});
  }
}

async function sendGoodbye(member) {
  const guild = member.guild;
  const settings = loadDB('settings');
  const guildSettings = settings[guild.id] || {};
  if (!guildSettings.goodbyeEnabled) return;

  const channel = guild.channels.cache.find(c => c.name === (guildSettings.welcomeChannel || config.welcomeChannel));
  if (!channel) return;

  const embed = new EmbedBuilder()
    .setTitle('👋 وداعاً!')
    .setDescription(`غادر **${member.user.tag}** السيرفر. نتمنى أن يعود!`)
    .setColor(config.errorColor)
    .setTimestamp();

  channel.send({ embeds: [embed] });
}

// ══════════════════════════════════════════════════════════════════
//  📋 الأوامر (Slash Commands)
// ══════════════════════════════════════════════════════════════════
const commands = [
  // ─── إدارة ───
  new SlashCommandBuilder()
    .setName('ban')
    .setDescription('🔨 حظر عضو من السيرفر')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption(o => o.setName('العضو').setDescription('العضو المراد حظره').setRequired(true))
    .addStringOption(o => o.setName('السبب').setDescription('سبب الحظر').setRequired(false)),

  new SlashCommandBuilder()
    .setName('unban')
    .setDescription('✅ رفع الحظر عن مستخدم')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption(o => o.setName('المعرف').setDescription('ID المستخدم').setRequired(true)),

  new SlashCommandBuilder()
    .setName('kick')
    .setDescription('👢 طرد عضو من السيرفر')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption(o => o.setName('العضو').setDescription('العضو المراد طرده').setRequired(true))
    .addStringOption(o => o.setName('السبب').setDescription('سبب الطرد').setRequired(false)),

  new SlashCommandBuilder()
    .setName('mute')
    .setDescription('🔇 كتم عضو')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName('العضو').setDescription('العضو المراد كتمه').setRequired(true))
    .addIntegerOption(o => o.setName('الوقت').setDescription('المدة بالدقائق').setRequired(false))
    .addStringOption(o => o.setName('السبب').setDescription('سبب الكتم').setRequired(false)),

  new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('🔊 رفع الكتم عن عضو')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName('العضو').setDescription('العضو').setRequired(true)),

  new SlashCommandBuilder()
    .setName('warn')
    .setDescription('⚠️ إنذار عضو')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName('العضو').setDescription('العضو').setRequired(true))
    .addStringOption(o => o.setName('السبب').setDescription('السبب').setRequired(true)),

  new SlashCommandBuilder()
    .setName('warnings')
    .setDescription('📋 عرض إنذارات عضو')
    .addUserOption(o => o.setName('العضو').setDescription('العضو').setRequired(false)),

  new SlashCommandBuilder()
    .setName('clear')
    .setDescription('🗑️ حذف رسائل')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(o => o.setName('العدد').setDescription('عدد الرسائل (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)),

  new SlashCommandBuilder()
    .setName('lockdown')
    .setDescription('🔒 قفل/فتح السيرفر')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addBooleanOption(o => o.setName('تفعيل').setDescription('تفعيل أو إلغاء').setRequired(true)),

  // ─── التذاكر ───
  new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('🎫 فتح تذكرة دعم')
    .addStringOption(o => o.setName('النوع').setDescription('نوع الطلب').setRequired(false)
      .addChoices(
        { name: 'دعم عام', value: 'دعم عام' },
        { name: 'بلاغ', value: 'بلاغ' },
        { name: 'اقتراح', value: 'اقتراح' },
        { name: 'شراكة', value: 'شراكة' },
      )),

  new SlashCommandBuilder()
    .setName('setup-tickets')
    .setDescription('⚙️ إعداد نظام التذاكر')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  // ─── اللفلات ───
  new SlashCommandBuilder()
    .setName('rank')
    .setDescription('📊 عرض مستواك')
    .addUserOption(o => o.setName('العضو').setDescription('العضو').setRequired(false)),

  new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('🏆 قائمة المتصدرين'),

  new SlashCommandBuilder()
    .setName('setxp')
    .setDescription('✏️ تعيين XP لعضو')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption(o => o.setName('العضو').setDescription('العضو').setRequired(true))
    .addIntegerOption(o => o.setName('الكمية').setDescription('كمية الـ XP').setRequired(true)),

  // ─── الحماية ───
  new SlashCommandBuilder()
    .setName('protection')
    .setDescription('🛡️ إعدادات الحماية')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(s => s.setName('antispam').setDescription('مكافحة السبام')
      .addBooleanOption(o => o.setName('تفعيل').setDescription('تفعيل/إلغاء').setRequired(true)))
    .addSubcommand(s => s.setName('antilinks').setDescription('حظر الروابط')
      .addBooleanOption(o => o.setName('تفعيل').setDescription('تفعيل/إلغاء').setRequired(true)))
    .addSubcommand(s => s.setName('antiinvites').setDescription('حظر الدعوات')
      .addBooleanOption(o => o.setName('تفعيل').setDescription('تفعيل/إلغاء').setRequired(true))),

  // ─── الترحيب ───
  new SlashCommandBuilder()
    .setName('welcome')
    .setDescription('👋 إعدادات الترحيب')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(s => s.setName('channel').setDescription('تعيين قناة الترحيب')
      .addChannelOption(o => o.setName('القناة').setDescription('القناة').setRequired(true)))
    .addSubcommand(s => s.setName('message').setDescription('تعيين رسالة الترحيب')
      .addStringOption(o => o.setName('الرسالة').setDescription('الرسالة ({user}, {server}, {count})').setRequired(true)))
    .addSubcommand(s => s.setName('autorole').setDescription('دور تلقائي عند الانضمام')
      .addRoleOption(o => o.setName('الدور').setDescription('الدور').setRequired(true)))
    .addSubcommand(s => s.setName('goodbye').setDescription('رسائل الوداع')
      .addBooleanOption(o => o.setName('تفعيل').setDescription('تفعيل/إلغاء').setRequired(true))),

  // ─── معلومات ───
  new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('👤 معلومات عضو')
    .addUserOption(o => o.setName('العضو').setDescription('العضو').setRequired(false)),

  new SlashCommandBuilder()
    .setName('serverinfo')
    .setDescription('🏠 معلومات السيرفر'),

  new SlashCommandBuilder()
    .setName('avatar')
    .setDescription('🖼️ عرض صورة عضو')
    .addUserOption(o => o.setName('العضو').setDescription('العضو').setRequired(false)),

  new SlashCommandBuilder()
    .setName('help')
    .setDescription('📖 قائمة الأوامر'),
].map(c => c.toJSON());

// ══════════════════════════════════════════════════════════════════
//  🎮 معالجة الأوامر
// ══════════════════════════════════════════════════════════════════
client.on(Events.InteractionCreate, async interaction => {
  try {
    // ── Slash Commands ──
    if (interaction.isChatInputCommand()) {
      const { commandName } = interaction;

      // ─── بان ───
      if (commandName === 'ban') {
        const target = interaction.options.getUser('العضو');
        const reason = interaction.options.getString('السبب') || 'لم يُذكر سبب';
        await banUser(interaction.guild, target.id, reason, interaction.user.tag);
        await interaction.reply({
          embeds: [new EmbedBuilder().setTitle('🔨 تم الحظر').setDescription(`تم حظر ${target.tag}\n**السبب:** ${reason}`).setColor(config.errorColor)],
        });
      }

      // ─── أنبان ───
      else if (commandName === 'unban') {
        const id = interaction.options.getString('المعرف');
        await interaction.guild.members.unban(id, `رفع الحظر بواسطة ${interaction.user.tag}`);
        await interaction.reply({ embeds: [new EmbedBuilder().setTitle('✅ تم رفع الحظر').setDescription(`تم رفع الحظر عن <@${id}>`).setColor(config.successColor)] });
      }

      // ─── طرد ───
      else if (commandName === 'kick') {
        const target = interaction.options.getMember('العضو');
        const reason = interaction.options.getString('السبب') || 'لم يُذكر سبب';
        await kickUser(interaction.guild, target, reason, interaction.user.tag);
        await interaction.reply({
          embeds: [new EmbedBuilder().setTitle('👢 تم الطرد').setDescription(`تم طرد ${target.user.tag}\n**السبب:** ${reason}`).setColor(config.warningColor)],
        });
      }

      // ─── كتم ───
      else if (commandName === 'mute') {
        const target = interaction.options.getUser('العضو');
        const minutes = interaction.options.getInteger('الوقت') || null;
        const reason = interaction.options.getString('السبب') || 'لم يُذكر سبب';
        await muteUser(interaction.guild, target.id, reason, minutes ? minutes * 60_000 : null);
        await interaction.reply({
          embeds: [new EmbedBuilder().setTitle('🔇 تم الكتم').setDescription(`تم كتم ${target.tag}\n**المدة:** ${minutes ? `${minutes} دقيقة` : 'دائم'}\n**السبب:** ${reason}`).setColor(config.warningColor)],
        });
      }

      // ─── رفع الكتم ───
      else if (commandName === 'unmute') {
        const target = interaction.options.getUser('العضو');
        await unmuteUser(interaction.guild, target.id, interaction.user.tag);
        await interaction.reply({ embeds: [new EmbedBuilder().setTitle('🔊 تم رفع الكتم').setDescription(`تم رفع الكتم عن ${target.tag}`).setColor(config.successColor)] });
      }

      // ─── إنذار ───
      else if (commandName === 'warn') {
        const target = interaction.options.getUser('العضو');
        const reason = interaction.options.getString('السبب');
        const count = saveWarning(interaction.guild.id, target.id, 'warn', reason, interaction.user.id);
        await interaction.reply({
          embeds: [new EmbedBuilder()
            .setTitle('⚠️ تم الإنذار')
            .setDescription(`تم إنذار ${target.tag}\n**السبب:** ${reason}\n**مجموع الإنذارات:** ${count}`)
            .setColor(config.warningColor)],
        });
        // عقوبات تلقائية
        if (count >= 5) await banUser(interaction.guild, target.id, 'تجاوز 5 إنذارات', 'النظام التلقائي');
        else if (count >= 3) await muteUser(interaction.guild, target.id, 'تجاوز 3 إنذارات', 3_600_000);
      }

      // ─── الإنذارات ───
      else if (commandName === 'warnings') {
        const target = interaction.options.getUser('العضو') || interaction.user;
        const warns = getWarnings(interaction.guild.id, target.id);
        const embed = new EmbedBuilder()
          .setTitle(`📋 إنذارات ${target.tag}`)
          .setColor(config.warningColor);
        if (warns.length === 0) {
          embed.setDescription('لا توجد إنذارات');
        } else {
          embed.setDescription(warns.map((w, i) =>
            `**${i + 1}.** ${w.type === 'warn' ? '⚠️' : w.type === 'kick' ? '👢' : '🔨'} ${w.reason} - <t:${Math.floor(w.timestamp / 1000)}:R>`
          ).join('\n'));
        }
        await interaction.reply({ embeds: [embed] });
      }

      // ─── حذف رسائل ───
      else if (commandName === 'clear') {
        const amount = interaction.options.getInteger('العدد');
        const deleted = await interaction.channel.bulkDelete(amount, true);
        await interaction.reply({ content: `✅ تم حذف **${deleted.size}** رسالة!`, ephemeral: true });
      }

      // ─── lockdown ───
      else if (commandName === 'lockdown') {
        const enable = interaction.options.getBoolean('تفعيل');
        await setLockdown(interaction.guild, enable);
        await interaction.reply({ content: `${enable ? '🔒 تم تفعيل' : '🔓 تم إلغاء'} الـ Lockdown`, ephemeral: true });
      }

      // ─── تذكرة ───
      else if (commandName === 'ticket') {
        const type = interaction.options.getString('النوع') || 'دعم عام';
        await createTicket(interaction, type);
      }

      // ─── إعداد التذاكر ───
      else if (commandName === 'setup-tickets') {
        const embed = new EmbedBuilder()
          .setTitle('🎫 نظام التذاكر')
          .setDescription('اضغط على الزر أدناه لفتح تذكرة دعم.\n\nسيتواصل معك أحد المشرفين في أقرب وقت.')
          .setColor(config.color)
          .setFooter({ text: interaction.guild.name });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('open_ticket_general').setLabel('🎫 دعم عام').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId('open_ticket_report').setLabel('🚨 بلاغ').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('open_ticket_suggest').setLabel('💡 اقتراح').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('open_ticket_partner').setLabel('🤝 شراكة').setStyle(ButtonStyle.Secondary),
        );

        await interaction.reply({ content: '✅ تم إعداد نظام التذاكر!', ephemeral: true });
        await interaction.channel.send({ embeds: [embed], components: [row] });
      }

      // ─── الرانك ───
      else if (commandName === 'rank') {
        const target = interaction.options.getUser('العضو') || interaction.user;
        const db = loadDB('levels');
        const userData = db[interaction.guild.id]?.[target.id] || { xp: 0, messages: 0 };
        const { level, currentXP, requiredXP } = getLevelFromXP(userData.xp);
        const percent = Math.round((currentXP / requiredXP) * 100);

        const embed = new EmbedBuilder()
          .setTitle(`📊 مستوى ${target.tag}`)
          .setThumbnail(target.displayAvatarURL())
          .addFields(
            { name: '🏅 المستوى', value: `${level}`, inline: true },
            { name: '✨ الـ XP', value: `${currentXP} / ${requiredXP}`, inline: true },
            { name: '💬 الرسائل', value: `${userData.messages || 0}`, inline: true },
            { name: '📈 التقدم', value: `${'█'.repeat(Math.floor(percent / 10))}${'░'.repeat(10 - Math.floor(percent / 10))} ${percent}%` },
          )
          .setColor(config.color);
        await interaction.reply({ embeds: [embed] });
      }

      // ─── المتصدرون ───
      else if (commandName === 'leaderboard') {
        const lb = getLeaderboard(interaction.guild.id);
        if (!lb.length) return interaction.reply({ content: '📊 لا توجد بيانات بعد!', ephemeral: true });

        const members = await Promise.all(
          lb.map(([id]) => interaction.guild.members.fetch(id).catch(() => null))
        );

        const desc = lb.map(([id, data], i) => {
          const member = members[i];
          const { level } = getLevelFromXP(data.xp);
          const medals = ['🥇', '🥈', '🥉'];
          const medal = medals[i] || `**${i + 1}.**`;
          return `${medal} ${member?.user.tag || `<@${id}>`} — المستوى ${level} (${data.xp} XP)`;
        }).join('\n');

        await interaction.reply({
          embeds: [new EmbedBuilder().setTitle('🏆 قائمة المتصدرين').setDescription(desc).setColor(config.color)],
        });
      }

      // ─── تعيين XP ───
      else if (commandName === 'setxp') {
        const target = interaction.options.getUser('العضو');
        const amount = interaction.options.getInteger('الكمية');
        const db = loadDB('levels');
        if (!db[interaction.guild.id]) db[interaction.guild.id] = {};
        if (!db[interaction.guild.id][target.id]) db[interaction.guild.id][target.id] = { xp: 0, messages: 0 };
        db[interaction.guild.id][target.id].xp = amount;
        saveDB('levels', db);
        await interaction.reply({ content: `✅ تم تعيين XP لـ ${target.tag} إلى **${amount}**`, ephemeral: true });
      }

      // ─── الحماية ───
      else if (commandName === 'protection') {
        const sub = interaction.options.getSubcommand();
        const enable = interaction.options.getBoolean('تفعيل');
        const settings = loadDB('settings');
        if (!settings[interaction.guild.id]) settings[interaction.guild.id] = {};
        const map = { antispam: 'antiSpam', antilinks: 'antiLinks', antiinvites: 'antiInvites' };
        settings[interaction.guild.id][map[sub]] = enable;
        saveDB('settings', settings);
        await interaction.reply({ content: `✅ تم ${enable ? 'تفعيل' : 'إلغاء'} نظام **${sub}**`, ephemeral: true });
      }

      // ─── الترحيب ───
      else if (commandName === 'welcome') {
        const sub = interaction.options.getSubcommand();
        const settings = loadDB('settings');
        if (!settings[interaction.guild.id]) settings[interaction.guild.id] = {};
        const gs = settings[interaction.guild.id];

        if (sub === 'channel') {
          gs.welcomeChannel = interaction.options.getChannel('القناة').name;
          await interaction.reply({ content: `✅ تم تعيين قناة الترحيب إلى ${interaction.options.getChannel('القناة')}`, ephemeral: true });
        } else if (sub === 'message') {
          gs.welcomeMessage = interaction.options.getString('الرسالة');
          await interaction.reply({ content: '✅ تم تعيين رسالة الترحيب', ephemeral: true });
        } else if (sub === 'autorole') {
          gs.autoRole = interaction.options.getRole('الدور').id;
          await interaction.reply({ content: `✅ سيتم إعطاء ${interaction.options.getRole('الدور')} للأعضاء الجدد`, ephemeral: true });
        } else if (sub === 'goodbye') {
          gs.goodbyeEnabled = interaction.options.getBoolean('تفعيل');
          await interaction.reply({ content: `✅ تم ${gs.goodbyeEnabled ? 'تفعيل' : 'إلغاء'} رسائل الوداع`, ephemeral: true });
        }
        saveDB('settings', settings);
      }

      // ─── معلومات العضو ───
      else if (commandName === 'userinfo') {
        const target = interaction.options.getMember('العضو') || interaction.member;
        const user = target.user;
        const roles = target.roles.cache.filter(r => r.id !== interaction.guild.id).map(r => r.toString()).join(', ') || 'لا توجد أدوار';
        const embed = new EmbedBuilder()
          .setTitle(`👤 ${user.tag}`)
          .setThumbnail(user.displayAvatarURL({ size: 256 }))
          .addFields(
            { name: '🆔 المعرف', value: user.id, inline: true },
            { name: '📅 تاريخ الإنشاء', value: `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`, inline: true },
            { name: '📥 تاريخ الانضمام', value: `<t:${Math.floor(target.joinedTimestamp / 1000)}:D>`, inline: true },
            { name: '🎭 الأدوار', value: roles.substring(0, 1024) },
          )
          .setColor(target.displayHexColor || config.color);
        await interaction.reply({ embeds: [embed] });
      }

      // ─── معلومات السيرفر ───
      else if (commandName === 'serverinfo') {
        const guild = interaction.guild;
        await guild.fetch();
        const embed = new EmbedBuilder()
          .setTitle(`🏠 ${guild.name}`)
          .setThumbnail(guild.iconURL({ size: 256 }))
          .addFields(
            { name: '🆔 المعرف', value: guild.id, inline: true },
            { name: '👑 المالك', value: `<@${guild.ownerId}>`, inline: true },
            { name: '👥 الأعضاء', value: `${guild.memberCount}`, inline: true },
            { name: '💬 القنوات', value: `${guild.channels.cache.size}`, inline: true },
            { name: '🎭 الأدوار', value: `${guild.roles.cache.size}`, inline: true },
            { name: '📅 تاريخ الإنشاء', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true },
          )
          .setColor(config.color);
        await interaction.reply({ embeds: [embed] });
      }

      // ─── الصورة ───
      else if (commandName === 'avatar') {
        const target = interaction.options.getUser('العضو') || interaction.user;
        const embed = new EmbedBuilder()
          .setTitle(`🖼️ صورة ${target.tag}`)
          .setImage(target.displayAvatarURL({ size: 1024, extension: 'png' }))
          .setColor(config.color);
        await interaction.reply({ embeds: [embed] });
      }

      // ─── المساعدة ───
      else if (commandName === 'help') {
        const embed = new EmbedBuilder()
          .setTitle('📖 قائمة الأوامر - NajmBot')
          .setColor(config.color)
          .addFields(
            { name: '🔨 الإدارة', value: '`/ban` `/unban` `/kick` `/mute` `/unmute` `/warn` `/warnings` `/clear` `/lockdown`' },
            { name: '🎫 التذاكر', value: '`/ticket` `/setup-tickets`' },
            { name: '📊 اللفلات', value: '`/rank` `/leaderboard` `/setxp`' },
            { name: '🛡️ الحماية', value: '`/protection antispam` `/protection antilinks` `/protection antiinvites`' },
            { name: '👋 الترحيب', value: '`/welcome channel` `/welcome message` `/welcome autorole` `/welcome goodbye`' },
            { name: 'ℹ️ المعلومات', value: '`/userinfo` `/serverinfo` `/avatar`' },
          )
          .setFooter({ text: 'NajmBot | بوت عربي متكامل' });
        await interaction.reply({ embeds: [embed] });
      }
    }

    // ── Button Interactions ──
    else if (interaction.isButton()) {
      const { customId } = interaction;

      if (customId.startsWith('open_ticket_')) {
        const typeMap = {
          open_ticket_general: 'دعم عام',
          open_ticket_report: 'بلاغ',
          open_ticket_suggest: 'اقتراح',
          open_ticket_partner: 'شراكة',
        };
        await createTicket(interaction, typeMap[customId] || 'عام');
      }

      else if (customId === 'close_ticket') {
        await closeTicket(interaction);
      }

      else if (customId === 'claim_ticket') {
        const db = loadDB('tickets');
        const ticket = Object.values(db[interaction.guild.id]?.tickets ?? {})
          .find(t => t.channelId === interaction.channel.id);
        if (ticket) {
          ticket.claimedBy = interaction.user.id;
          saveDB('tickets', db);
        }
        await interaction.reply({ content: `✋ تم استلام التذكرة بواسطة ${interaction.user}` });
      }
    }

  } catch (error) {
    console.error('[Error]', error);
    const reply = { content: `❌ حدث خطأ: \`${error.message}\``, ephemeral: true };
    if (interaction.deferred || interaction.replied) {
      interaction.followUp(reply).catch(() => {});
    } else {
      interaction.reply(reply).catch(() => {});
    }
  }
});

// ══════════════════════════════════════════════════════════════════
//  📨 معالجة الرسائل (XP + حماية)
// ══════════════════════════════════════════════════════════════════
client.on(Events.MessageCreate, async message => {
  if (message.author.bot || !message.guild) return;

  const settings = loadDB('settings');
  const gs = settings[message.guild.id] || {};

  // الحماية
  if (gs.antiLinks || gs.antiInvites) {
    if (checkLinks(message)) return;
  }
  if (gs.antiSpam) {
    if (await checkSpam(message)) return;
  }

  // XP
  const key = `${message.guild.id}-${message.author.id}`;
  const now = Date.now();
  if (!xpCooldowns.has(key) || now - xpCooldowns.get(key) >= XP_COOLDOWN) {
    xpCooldowns.set(key, now);
    const xpGain = Math.floor(Math.random() * (XP_PER_MESSAGE.max - XP_PER_MESSAGE.min + 1)) + XP_PER_MESSAGE.min;
    const totalXP = addXP(message.guild.id, message.author.id, xpGain);
    const oldLevel = getLevelFromXP(totalXP - xpGain).level;
    const newLevel = getLevelFromXP(totalXP).level;

    if (newLevel > oldLevel) {
      const embed = new EmbedBuilder()
        .setTitle('🎉 ترقية مستوى!')
        .setDescription(`مبروك ${message.author}! وصلت للمستوى **${newLevel}** 🏅`)
        .setColor(config.successColor)
        .setThumbnail(message.author.displayAvatarURL());
      message.channel.send({ embeds: [embed] });
    }
  }
});

// ══════════════════════════════════════════════════════════════════
//  👋 انضمام ومغادرة الأعضاء
// ══════════════════════════════════════════════════════════════════
client.on(Events.GuildMemberAdd, async member => {
  await sendWelcome(member);
  await checkRaid(member.guild, member);
  logAction(member.guild, '📥 انضمام عضو', `${member.user.tag} انضم للسيرفر\n**المعرف:** ${member.id}`, config.successColor);
});

client.on(Events.GuildMemberRemove, async member => {
  await sendGoodbye(member);
  logAction(member.guild, '📤 مغادرة عضو', `${member.user.tag} غادر السيرفر`, config.warningColor);
});

// ══════════════════════════════════════════════════════════════════
//  🚀 تسجيل الأوامر وتشغيل البوت
// ══════════════════════════════════════════════════════════════════
async function registerCommands() {
  const rest = new REST().setToken(config.token);
  try {
    console.log('⏳ جاري تسجيل أوامر Slash...');
    await rest.put(Routes.applicationCommands(config.clientId), { body: commands });
    console.log('✅ تم تسجيل الأوامر بنجاح!');
  } catch (error) {
    console.error('❌ خطأ في تسجيل الأوامر:', error);
  }
}

client.once(Events.ClientReady, async c => {
  console.log(`✅ البوت جاهز: ${c.user.tag}`);
  c.user.setPresence({
    status: 'online',
    activities: [{ name: '⭐ NajmBot | /help', type: 3 }],
  });
  await registerCommands();
});

client.login(config.token);
