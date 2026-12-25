import WhatsAppAccount from "../models/WhatsAppAccount.js";
import axios from "axios";

const GRAPH_API_URL = "https://graph.facebook.com/v19.0";

export const getAccounts = async (req, res) => {
  try {
    const accounts = await WhatsAppAccount.find();
    res.json(accounts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const addAccount = async (req, res) => {
  try {
    const account = new WhatsAppAccount(req.body);
    await account.save();
    res.status(201).json(account);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

export const updateAccount = async (req, res) => {
  try {
    const account = await WhatsAppAccount.findByIdAndUpdate(req.params.id, req.body, { new: true });
    res.json(account);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

export const deleteAccount = async (req, res) => {
  try {
    await WhatsAppAccount.findByIdAndDelete(req.params.id);
    res.json({ message: "Account deleted" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const embeddedSignupCallback = async (req, res) => {
  try {
    const { code, wabaId, phoneNumberId, name } = req.body;
    const appId = process.env.META_APP_ID || "27556898590656043";
    const appSecret = process.env.META_APP_SECRET;

    if (!appSecret) {
      return res.status(400).json({ error: "META_APP_SECRET is not configured in backend .env" });
    }

    let accessToken = "";

    // 1. Exchange authorization code for access token
    if (code) {
      const tokenRes = await axios.get(`${GRAPH_API_URL}/oauth/access_token`, {
        params: {
          client_id: appId,
          client_secret: appSecret,
          code
        }
      });
      accessToken = tokenRes.data.access_token;
    }

    if (!accessToken) {
      return res.status(400).json({ error: "Failed to obtain access token from Meta" });
    }

    if (!wabaId || !phoneNumberId) {
      return res.status(400).json({ error: "Missing wabaId or phoneNumberId from Meta Embedded Signup" });
    }

    // 2. Subscribe the app to webhooks for this WABA
    try {
      await axios.post(
        `${GRAPH_API_URL}/${wabaId}/subscribed_apps`,
        {},
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      console.log(`✅ Subscribed app webhook to WABA: ${wabaId}`);
    } catch (subErr) {
      console.warn("⚠️ Webhook subscription warning:", subErr.response?.data || subErr.message);
    }

    // 3. Fetch phone number details for display name / phone number
    let displayPhone = "";
    let verifiedName = name || "WhatsApp Number";
    try {
      const phoneRes = await axios.get(`${GRAPH_API_URL}/${phoneNumberId}`, {
        params: { fields: "display_phone_number,verified_name" },
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      displayPhone = phoneRes.data.display_phone_number || "";
      if (phoneRes.data.verified_name) {
        verifiedName = phoneRes.data.verified_name;
      }
    } catch (phoneErr) {
      console.warn("⚠️ Could not fetch phone details:", phoneErr.response?.data || phoneErr.message);
    }

    // 4. Save or update WhatsAppAccount in DB
    const account = await WhatsAppAccount.findOneAndUpdate(
      { phoneNumberId },
      {
        name: verifiedName,
        phoneNumberId,
        wabaId,
        accessToken,
        phoneNumber: displayPhone,
        isActive: true
      },
      { upsert: true, new: true }
    );

    res.status(200).json({ message: "WhatsApp account connected successfully!", account });
  } catch (error) {
    console.error("❌ Embedded Signup Error:", error.response?.data || error.message);
    res.status(500).json({
      error: error.response?.data?.error?.message || error.message || "Embedded signup failed"
    });
  }
};
