# 伙伴状态头像素材

伙伴状态头像可以为伙伴的六种状态分别设置头像。状态变化时，侧栏会自动换图。
桌面端打开伙伴设置，进入「资料 → 伙伴状态头像」即可设置。

当前内置的是以 Cindy 原头像为参考绘制的六张透明贴图，存放在
`apps/desktop/src/renderer/assets/bot-status/`。发色以深黑为主，蓝色是冷光高光，红色只落在发丝外缘。
导出时在四周留透明边距，把脸和状态道具保留在侧栏圆形裁切内。
替换内置图后，用 `pnpm ui:check --page teammates-section --case status-avatar-contrast --theme all --engine electron`
检查浅色、深色侧栏，并复核随图更新的像素快照。

状态变化时，新贴图在旧贴图上淡入（`--motion-fast`）；「工作中」按
`status-artwork-breathing` 呼吸（同一节奏，下限 0.7，不像圆点那样淡到 0.3）；进入「已完成」
时整枚头像弹一次（复用 §14.4 登记的 `status-done-pop`）。首帧不播任何动效，减弱动效下
淡入、呼吸、弹跳全部停住，直接换图。呼吸可在这节设置里全局关闭
（`bots.statusAvatarBreathing`，本机保存，默认开）。
`pnpm ui:check --page bot-status-avatar --case all --theme all --engine electron`
覆盖这几种表现，其中 `motion`、`done-pop` 两个 case 会临时关掉减少动效来跑真实动画。

- `bust/` —— 上一版内置素材（B 组，半身特写）。
- `fullbody/` —— 备选素材（A 组，全身表情包）。
- `*-sheet.png` —— A、B 两组的六态总览。
