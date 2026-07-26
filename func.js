const fdk = require('@fnproject/fdk');
const common = require('oci-common');
const secrets = require('oci-secrets');
const axios = require('axios');
const { MongoClient } = require("mongodb");

const deleteNotifyLine = async (messageContent, line_token) => {
  const LINE_MESSAGING_API_PUSH_URL = process.env.LINE_MESSAGING_API_PUSH_URL;

  try {
    // LINE Messaging APIを呼び出して削除完了通知を送る
    await axios.post(LINE_MESSAGING_API_PUSH_URL, {
      to: messageContent.userId,
      messages: [
        {
          type: 'textV2',
          text: `${messageContent.deleteTargetMonth}月より前の割り勘結果を${messageContent.deletedCount}件、DBから削除したNya！`,
          substitution: {
            "cat": {
              "type": "emoji",
              "productId": "5ac21184040ab15980c9b43a",
              "emojiId": "007"
            }
          }
        }
      ]
    },
      {
        headers: {
          'Authorization': `Bearer ${line_token}`,
          'Content-Type': 'application/json'
        }
      });
  } catch (e) {

  }
}

fdk.handle(async function (input) {

  // 変数初期化
  const ADB_SECRETOCID = process.env.ADB_SECRETOCID; // シークレット OCID 
  const LINE_SECRETOCID = process.env.LINE_SECRETOCID; // LINEのチャネルアクセストークンが格納されたシークレット OCID
  const YOTSUYAKU_ID = process.env.YOTSUYAKU_ID; // yotuyakuのLINEユーザID
  let adb_url = '';
  let line_token = '';
  // 削除する対象月を取得（JSTで2ヶ月以上前）
  const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
  const nowJst = new Date(Date.now() + JST_OFFSET_MS);
  const targetMonth = new Date(nowJst.getFullYear(), nowJst.getMonth() - 1, 1); // 前月の1日

  // ADBの接続URLをVaultから取得
  const provider = await common.ResourcePrincipalAuthenticationDetailsProvider.builder();
  const secretsClient = new secrets.SecretsClient({
    authenticationDetailsProvider: provider
  });

  try {
    // ADBの接続URLをVaultから取得
    const adb_response_obj = await secretsClient.getSecretBundle({ secretId: ADB_SECRETOCID });
    if (!adb_response_obj.secretBundle) {
      throw new Error(`Secret bundle not found for ADB_SECRETOCID: ${ADB_SECRETOCID}`);
    }
    const adb_response = adb_response_obj.secretBundle.secretBundleContent.content;
    adb_url = Buffer.from(adb_response, 'base64').toString('utf-8');

    // LINEのチャネルアクセストークンをVaultから取得
    const line_response_obj = await secretsClient.getSecretBundle({ secretId: LINE_SECRETOCID });
    if (!line_response_obj.secretBundle) {
      throw new Error(`Secret bundle not found for LINE_SECRETOCID: ${LINE_SECRETOCID}`);
    }
    const line_response = line_response_obj.secretBundle.secretBundleContent.content;
    line_token = Buffer.from(line_response, 'base64').toString('utf-8');

  } catch (e) {
    console.error("Vault error:", e);
    return { error: e.toString() };
  }

  // ADBからデータ削除
  const client = new MongoClient(adb_url);
  await client.connect();
  const database = client.db('appuser');
  const collection = database.collection('receipt');

  const query = {
    register_date: { $lt: targetMonth }
  };

  try {
    const deleteResult = await collection.deleteMany(query);

    const messageContent = {
      userId: YOTSUYAKU_ID,
      deleteTargetMonth: targetMonth.toISOString().slice(0, 7), // "YYYY-MM"形式
      deletedCount: deleteResult.deletedCount,
    }
    deleteNotifyLine(messageContent, line_token);
  } catch (e) {
    console.error("ADB error:", e);
    return { error: e.toString() };
  };


  return { 'message': targetMonth.toISOString() };
})
