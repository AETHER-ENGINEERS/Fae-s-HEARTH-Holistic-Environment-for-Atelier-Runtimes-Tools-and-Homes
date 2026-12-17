# HEARTH's PEFT runner (src/tune/runners/peft.mjs): a LoRA on her trajectories, on an NVIDIA card.
# Reads <data>/train.jsonl and valid.jsonl ({ messages, tools } per line), formats each with the model's own chat
# template, trains a LoRA, and writes the adapter to <out>. Prints "Val loss <x>" after each evaluation, which HEARTH
# reads into the run's card. fp32 on Pascal (a GTX 1080 Ti has no bf16 and slow fp16); bf16 or fp16 on newer cards.
# Needs: torch (a build with this card's compute capability), transformers, peft, datasets.
import argparse, json, os

p = argparse.ArgumentParser()
for name, kind, default in [("model", str, None), ("data", str, None), ("out", str, None), ("seq", int, 2048),
                            ("epochs", int, 2), ("batch", int, 1), ("precision", str, "fp32"), ("rank", int, 16), ("lr", float, 2e-4)]:
    p.add_argument("--" + name, type=kind, default=default, required=default is None)
a = p.parse_args()

import torch
from datasets import Dataset
from peft import LoraConfig, get_peft_model
from transformers import AutoModelForCausalLM, AutoTokenizer, DataCollatorForLanguageModeling, Trainer, TrainerCallback, TrainingArguments

dtype = {"fp32": torch.float32, "bf16": torch.bfloat16, "fp16": torch.float16}[a.precision]
tok = AutoTokenizer.from_pretrained(a.model)
if tok.pad_token is None:
    tok.pad_token = tok.eos_token
model = AutoModelForCausalLM.from_pretrained(a.model, torch_dtype=dtype, device_map="auto")
model = get_peft_model(model, LoraConfig(r=a.rank, lora_alpha=a.rank * 2, lora_dropout=0.05, task_type="CAUSAL_LM", target_modules="all-linear"))


def load(name):
    rows = []
    with open(os.path.join(a.data, name), encoding="utf-8") as f:
        for line in f:
            if line.strip():
                ex = json.loads(line)
                text = tok.apply_chat_template(ex["messages"], tools=ex.get("tools"), tokenize=False)
                rows.append(tok(text, truncation=True, max_length=a.seq))
    return Dataset.from_list(rows)


class Say(TrainerCallback):
    def on_evaluate(self, args, state, control, metrics=None, **kw):
        if metrics and "eval_loss" in metrics:
            print(f"Iter {state.global_step}: Val loss {metrics['eval_loss']:.4f}", flush=True)


trainer = Trainer(
    model=model,
    args=TrainingArguments(output_dir=a.out, num_train_epochs=a.epochs, per_device_train_batch_size=a.batch, learning_rate=a.lr,
                           logging_steps=10, eval_strategy="epoch", save_strategy="epoch", report_to=[],
                           bf16=a.precision == "bf16", fp16=a.precision == "fp16", gradient_checkpointing=True),
    train_dataset=load("train.jsonl"), eval_dataset=load("valid.jsonl"),
    data_collator=DataCollatorForLanguageModeling(tok, mlm=False), callbacks=[Say()],
)
trainer.train()
model.save_pretrained(a.out)
print("Done: the adapter is in", a.out, flush=True)
