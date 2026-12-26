# Collect files from one owner

[中文指南](#中文指南) · [Project overview](../README.md)

A buyer needs one corrected cover photo. The supplier calls it `new.jpg` and has no access to the internal spreadsheet. The buyer can send a small offline HTML form. The supplier adds a photo under the requested item, then sends a ZIP back. RowParcel uses the form to find the right row and checks the file again.

## Try both sides in the sample

1. Open **RowParcel.html → Follow-ups**. Find Mika. Expand **Try a reply with a sample photo** and download `Pebble.jpg`. This practice image is created from the built-in illustration.
2. Click **Create form** on Mika’s card. The preview should show **ST-105 · Pebble clock** and its cover requirement. The two covers for ST-101 need a local decision, so the form leaves them out.
3. Click **Download form**. Keep this project open or save a **Full backup**. You can switch tabs to play the supplier.
4. Open the downloaded HTML in a desktop browser. Click **Add file**, select `Pebble.jpg` and download the ZIP. The browser saves the ZIP locally. In a real handoff the supplier sends this ZIP back through an agreed channel.
5. In the original project, choose **Follow-ups → Import reply ZIP**. Inspect the destination and thumbnail. Click **Add selected**. ST-105 becomes ready, the original 320 × 320 image stays under **Files → Ignored**, and the complete count rises from 7 to 8. Undo restores the previous state.

## Use a real list

Give each recipient a distinct value in the **Owner** column. If two people have the same name, include a supplier code. Forms are grouped by the exact owner value after trimming surrounding whitespace. A blank owner allows one row ID per form. Check every selected row before sharing.

Only missing requirements and necessary replacements appear. Resolve competing versions and ambiguous file assignments in **Checklist**. Optional extras already beyond the minimum do not trigger a request. Use the search box and clear or select items to split a long list.

| What travels | Included |
| --- | --- |
| Form HTML | One recipient label, selected row IDs and names, requirement IDs and names, quantities, file constraints, matching references and the offline form code |
| Reply ZIP | Only the submitted files and a small manifest mapping their relative paths to the selected requirements |
| Copyable message | A summary that can include the names of files already assigned to this owner. Ambiguous filenames stay in internal reports |
| Project JSON or full backup | Private working material. Keep this with the reviewer. Backups include every original, even ignored files |

The form omits original files, original filenames, other owners’ rows, aliases and matching keywords. Existing images and documents can contain embedded information such as author names or coordinates. The reply preserves the submitted bytes. Inspect the material before sharing. Forms and archives are unencrypted. Use trusted files and a transfer channel you control. Neither side uploads anything automatically.

## If a reply is late or incomplete

- **Resume the batch.** Save the project after creating the form. On a different day, open that save. A full backup includes the files. With a project JSON, first reattach the original files and re-import any earlier reply ZIPs you need. Keep originals and reply ZIPs until the job is finished. Save legacy projects again in 0.2 before distributing forms.
- **Wrong batch.** Starting a new project or replacing the list creates a new batch ID. Editing a recipient, row name or required format can also invalidate a form. Reopen the correct saved project, or issue a fresh form. The matching reference helps prevent mistakes. Verify the sender separately.
- **Partial return.** A supplier can send fewer files and use the same form later. Files already present in a requirement are skipped by content. If too many versions arrive for the remaining spaces, choose the ones to keep. A failed file cannot displace an original. Selected valid replacements move the previous invalid versions to Ignored.
- **Unexpected ZIP.** Import the original ZIP exported by the supplier form without modifying its manifest or paths. If ordinary files arrive by other means, link them in the checklist. A reply ZIP is reviewed in the web app. The CLI can check a saved full backup after review.

One form holds at most 1,000 requirements, with a 2,000,000-character limit on serialized items. Each reply accepts up to 2,000 files totaling 128 MiB. The manifest is limited to 4 MiB and the entire archive to 136 MiB. Use smaller batches for larger transfers. Use portable filenames of at most 255 UTF-8 bytes and avoid device names, leading dots, trailing spaces or punctuation reserved by Windows.

## 中文指南

买家缺一张合格的座钟主图。供应商只有一张叫 `新图.jpg` 的照片，也接触不到内部表格。买家可以发一张离线补件单，供应商在对应位置选图、下载 ZIP 并发回。买家核对后，照片就会归到正确的编号。

### 先用样例演练

1. 打开 **RowParcel.html → 补件文案**，在 Mika 的卡片里展开 **用样例照片试一次补交**，点击 **下载练习照片**，得到 `Pebble.jpg`。
2. 点击 **生成补件单**。预览中只有 **ST-105 · 卵石座钟** 的主图要求。ST-101 有两张主图，需要内部选定版本，因此不会让对方重复交图。
3. 点击 **下载补件单**。原项目先保持打开。如果改天再试，请先保存完整备份。
4. 双击刚下载的 HTML，用电脑浏览器打开。把 `Pebble.jpg` 添到座钟下面，下载 ZIP。实际使用时，由供应商自行发回这个 ZIP。
5. 回到原页面，点击 **补件文案 → 导入回传 ZIP**。确认归属和缩略图后，点 **确认归位**。齐件数从 7 升到 8，原来的 320 × 320 小图仍保留在 **文件库 → 已忽略**。撤销即可回到导入前。

### 使用自己的清单

- **收件人要能区分。** 同名供应商建议加代号。工具去掉负责人字段首尾的空白后按原值分组。未指定负责人时，一张单据只允许一个编号。发送前逐项核对预览。
- **材料按需收取。** 只列出缺少和必须替换的材料。冲突版本和归属不明确的文件先在核对表里处理。数量已足时，可选的额外文件不会触发补件。
- **发单只发 HTML。** 其中有一位收件人的标识、选中的行编号和名称、材料标识和名称、数量、规格、匹配标识以及离线表单。原件、原文件名、其他负责人的清单、别名和匹配关键词不会写进去。复制的文案可能包含已明确归属的文件名，发前请先检查。
- **回传只发 ZIP。** 它含本次提交的原件和归位清单。文件内容保持不变，照片定位、文档作者等信息也可能一同带出。文件未加密，请确认来源和传输渠道。双方都需手动发送。
- **关闭前保存原项目。** 完整备份里有所有文件，包括已忽略的原件，请留作自用。只保存项目 JSON 时，重新打开后要先选择原始文件夹，并重新导入之前的回传 ZIP。用新版打开旧项目后，在发单前重新保存一次。
- **收到部分补件也能先导入。** 对方下次仍可用同一份表单。相同要求下，内容重复的文件会跳过。回传版本太多时需要人工选择，合格替换件确认后，旧的不合格版本移到「已忽略」。
- **提示批次不符时**，打开当时保存的项目。新建项目、替换清单都会产生新的批次标识。修改负责人、行名称或规格也可能使旧单据失效，此时请重新生成。批次标识只帮助核对归属，请自行确认发送人身份。

每张补件单最多 1,000 项，序列化后的项目合计最多 200 万个字符。每个回传包最多 2,000 份原件，合计 128 MiB，归位清单限 4 MiB，整个 ZIP 限 136 MiB。文件名以 UTF-8 编码计算不超过 255 字节，避免隐藏文件和 Windows 保留字符。请在网页里导入回传包，审核后可用命令行复核完整备份。
